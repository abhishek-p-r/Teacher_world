"use client"

import { useState, useEffect, useMemo } from "react"
import { Link, useNavigate } from "react-router-dom"
import axios from "axios"
import Logo from "./Logo"
import { API_URL } from "../config/api"

const normalizeUrl = (url) => {
  if (!url) return null
  if (/^https?:\/\//i.test(url)) return url
  const base = API_URL.replace(/\/api\/?$/i, "")
  if (url.startsWith("/")) return `${base}${url}`
  return `${base}/${url}`
}

const formatDateTime = (value) => {
  if (!value) return "N/A"
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return "N/A"
  return d.toLocaleString()
}

const formatSalary = (job) => {
  if (!job) return "Not specified"
  if (job.salaryRange) return job.salaryRange
  if (job.salary?.min || job.salary?.max) {
    const currency = job.salary.currency || "₹"
    if (job.salary.min && job.salary.max) return `${currency}${job.salary.min} - ${currency}${job.salary.max}`
    return `${currency}${job.salary.min || job.salary.max}`
  }
  return "Not specified"
}

export default function InterviewHistoryView({ role = "institution" }) {
  const isInstitution = role === "institution"
  const [interviews, setInterviews] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [searchTerm, setSearchTerm] = useState("")
  const [statusFilter, setStatusFilter] = useState("all-history")
  const [expandedId, setExpandedId] = useState(null)

  const token = localStorage.getItem("accessToken")
  const navigate = useNavigate()

  const fetchHistory = async (includeAll = false) => {
    try {
      setLoading(true)
      setError(null)
      const url = `${API_URL}/interviews/history${includeAll ? "?includeAll=true" : ""}`
      const response = await axios.get(url, {
        headers: { Authorization: `Bearer ${token}` },
      })
      setInterviews(Array.isArray(response.data) ? response.data : [])
    } catch (err) {
      const message = err.response?.data?.message || err.message || "Failed to fetch interview history"
      setError(message)
      console.error("Interview history fetch error:", err)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (!token) {
      navigate(isInstitution ? "/login-institution" : "/login-teacher")
      return
    }
    fetchHistory(statusFilter === "all-records")
  }, [token, statusFilter])

  const getStatusColor = (interview) => {
    if (interview.deletedAt) return "#dc2626"
    const colors = {
      pending: "#f39c12",
      scheduled: "#2563eb",
      accepted: "#27ae60",
      rejected: "#e74c3c",
      rescheduled: "#9b59b6",
      completed: "#059669",
      cancelled: "#dc2626",
    }
    return colors[interview.status] || "#64748b"
  }

  const getStatusLabel = (interview) => {
    if (interview.deletedAt) return "Deleted"
    const labels = {
      pending: "Pending",
      accepted: "Accepted",
      scheduled: "Scheduled",
      rejected: "Rejected",
      rescheduled: "Rescheduled",
      completed: "Completed",
      cancelled: "Cancelled",
    }
    return labels[interview.status] || interview.status || "Unknown"
  }

  const stats = useMemo(() => {
    const total = interviews.length
    const deleted = interviews.filter((iv) => Boolean(iv.deletedAt) || iv.status === "cancelled").length
    const completed = interviews.filter((iv) => iv.status === "completed").length
    const rejected = interviews.filter((iv) => iv.status === "rejected").length
    const pastScheduled = interviews.filter(
      (iv) => !iv.deletedAt && !["cancelled", "completed", "rejected"].includes(iv.status)
    ).length
    return { total, deleted, completed, rejected, pastScheduled }
  }, [interviews])

  const filteredInterviews = useMemo(() => {
    const q = searchTerm.trim().toLowerCase()
    return interviews.filter((iv) => {
      if (statusFilter === "deleted" && !iv.deletedAt && iv.status !== "cancelled") return false
      if (statusFilter === "completed" && iv.status !== "completed") return false
      if (statusFilter === "rejected" && iv.status !== "rejected") return false
      if (
        statusFilter === "past-scheduled" &&
        (iv.deletedAt || ["cancelled", "completed", "rejected"].includes(iv.status))
      ) {
        return false
      }

      if (!q) return true
      const teacherName = iv.teacher?.name || ""
      const teacherEmail = iv.teacher?.email || iv.teacher?.userId?.email || ""
      const teacherPhone = iv.teacher?.phone || ""
      const instName = iv.institution?.institutionName || ""
      const position = iv.position || iv.jobId?.title || ""
      const interviewer = iv.interviewerName || ""
      const notes = iv.notes || ""
      const subjects = Array.isArray(iv.teacher?.subjects) ? iv.teacher.subjects.join(" ") : ""

      return [teacherName, teacherEmail, teacherPhone, instName, position, interviewer, notes, subjects]
        .join(" ")
        .toLowerCase()
        .includes(q)
    })
  }, [interviews, searchTerm, statusFilter])

  const backInterviewsPath = isInstitution ? "/institution/interviews" : "/teacher/interviews"
  const dashboardPath = isInstitution ? "/dashboard/institution" : "/dashboard/teacher"

  return (
    <div style={{ background: "#f9fafb", minHeight: "100vh" }}>
      <nav className="navbar">
        <div className="container flex justify-between">
          <Link to="/" className="navbar-brand" style={{ textDecoration: "none" }}>
            <Logo />
          </Link>
          <div className="flex gap-2" style={{ flexWrap: "wrap" }}>
            <Link to={backInterviewsPath} className="btn btn-primary btn-sm">
              ← Active Interviews
            </Link>
            <Link to={dashboardPath} className="btn btn-secondary btn-sm">
              Dashboard
            </Link>
            {isInstitution ? (
              <Link to="/institution/applications" className="btn btn-secondary btn-sm">
                Applications
              </Link>
            ) : (
              <Link to="/jobs" className="btn btn-secondary btn-sm">
                Browse Jobs
              </Link>
            )}
            <button
              onClick={() => {
                localStorage.removeItem("accessToken")
                localStorage.removeItem("user")
                localStorage.removeItem("teacherProfile")
                navigate(isInstitution ? "/login-institution" : "/login-teacher")
              }}
              className="btn btn-secondary btn-sm"
            >
              Logout
            </button>
          </div>
        </div>
      </nav>

      <section style={{ padding: "2rem 0", background: "#f8f9fa", minHeight: "calc(100vh - 80px)" }}>
        <div className="container">
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "flex-start",
              flexWrap: "wrap",
              gap: "1rem",
              marginBottom: "1.5rem",
            }}
          >
            <div>
              <h1 style={{ marginBottom: "0.5rem", color: "#1e293b" }}>📜 Interview History</h1>
              <p style={{ color: "#64748b", margin: 0 }}>
                {isInstitution
                  ? "Complete database archive of previous, completed, cancelled, and deleted interviews with full candidate & meeting details."
                  : "Complete database archive of your previous, completed, cancelled, and deleted interviews."}
              </p>
            </div>
            <button
              type="button"
              onClick={() => fetchHistory(statusFilter === "all-records")}
              className="btn btn-secondary btn-sm"
            >
              🔄 Refresh History
            </button>
          </div>

          {/* Summary Stats */}
          <div
            className="grid"
            style={{
              gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))",
              gap: "1rem",
              marginBottom: "1.5rem",
            }}
          >
            {[
              { label: "Total Records", value: stats.total, color: "#1a5490" },
              { label: "Deleted / Cancelled", value: stats.deleted, color: "#dc2626" },
              { label: "Completed", value: stats.completed, color: "#059669" },
              { label: "Rejected", value: stats.rejected, color: "#e11d48" },
              { label: "Past Scheduled", value: stats.pastScheduled, color: "#7c3aed" },
            ].map((item) => (
              <div
                key={item.label}
                className="card"
                style={{
                  background: "white",
                  textAlign: "center",
                  padding: "1rem",
                  borderTop: `4px solid ${item.color}`,
                }}
              >
                <div style={{ fontSize: "0.8rem", color: "#64748b", fontWeight: 600 }}>{item.label}</div>
                <div style={{ fontSize: "1.75rem", fontWeight: 700, color: item.color, marginTop: "0.25rem" }}>
                  {item.value}
                </div>
              </div>
            ))}
          </div>

          {/* Search & Filter */}
          <div
            className="card"
            style={{
              background: "white",
              marginBottom: "1.5rem",
              display: "flex",
              gap: "1rem",
              flexWrap: "wrap",
              alignItems: "center",
            }}
          >
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder={
                isInstitution
                  ? "Search by candidate name, email, phone, subject, position, or notes..."
                  : "Search by institution, position, interviewer, or notes..."
              }
              style={{
                flex: "1 1 280px",
                padding: "0.65rem 0.9rem",
                border: "1px solid #cbd5e1",
                borderRadius: "0.5rem",
                fontSize: "0.95rem",
              }}
            />
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              style={{
                padding: "0.65rem 0.9rem",
                border: "1px solid #cbd5e1",
                borderRadius: "0.5rem",
                fontSize: "0.95rem",
                background: "white",
              }}
            >
              <option value="all-history">All Previous & Deleted History</option>
              <option value="deleted">Deleted / Cancelled Only</option>
              <option value="completed">Completed Only</option>
              <option value="rejected">Rejected Only</option>
              <option value="past-scheduled">Past Scheduled Only</option>
              <option value="all-records">All Interviews (Including Active)</option>
            </select>
          </div>

          {loading && (
            <div className="card text-center" style={{ background: "white", padding: "3rem" }}>
              <div style={{ fontSize: "2.5rem", marginBottom: "0.75rem" }}>📜</div>
              <p style={{ color: "#64748b" }}>Loading interview history...</p>
            </div>
          )}

          {error && (
            <div className="card text-center" style={{ background: "white", padding: "2.5rem" }}>
              <p style={{ color: "#dc2626", marginBottom: "1rem" }}>⚠️ {error}</p>
              <button
                type="button"
                onClick={() => fetchHistory(statusFilter === "all-records")}
                className="btn btn-primary"
              >
                Try Again
              </button>
            </div>
          )}

          {!loading && !error && filteredInterviews.length === 0 && (
            <div className="card text-center" style={{ background: "white", padding: "3rem" }}>
              <div style={{ fontSize: "3.5rem", marginBottom: "1rem" }}>📂</div>
              <h3 style={{ marginBottom: "0.75rem", color: "#1e293b" }}>No Interview History Found</h3>
              <p style={{ color: "#64748b", marginBottom: "1.5rem" }}>
                Completed, past, cancelled, and deleted interviews will appear here automatically.
              </p>
              <Link to={backInterviewsPath} className="btn btn-primary">
                Go to Active Interviews
              </Link>
            </div>
          )}

          {!loading && !error && filteredInterviews.length > 0 && (
            <div style={{ display: "flex", flexDirection: "column", gap: "1.25rem" }}>
              {filteredInterviews.map((interview) => {
                const teacher = interview.teacher || {}
                const inst = interview.institution || {}
                const job = interview.jobId || {}
                const teacherEmail = teacher.email || teacher.userId?.email || "Not provided"
                const instEmail = inst.userId?.email || "Not provided"
                const teacherLocation =
                  [teacher.city, teacher.state, teacher.country].filter(Boolean).join(", ") ||
                  teacher.currentAddress ||
                  "Not provided"
                const instLocation =
                  [inst.address, inst.city, inst.state, inst.country].filter(Boolean).join(", ") || "Not provided"
                const isExpanded = isInstitution || expandedId === interview._id
                const historyEvents = Array.isArray(interview.actionHistory) ? interview.actionHistory : []

                return (
                  <div
                    key={interview._id}
                    className="card"
                    style={{
                      background: "white",
                      border: interview.deletedAt ? "1px solid #fecaca" : "1px solid #e2e8f0",
                      padding: "1.5rem",
                    }}
                  >
                    {/* Card Header */}
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "flex-start",
                        flexWrap: "wrap",
                        gap: "0.75rem",
                        marginBottom: "1rem",
                        paddingBottom: "0.75rem",
                        borderBottom: "1px solid #f1f5f9",
                      }}
                    >
                      <div>
                        <h3 style={{ margin: "0 0 0.25rem 0", color: "#0f172a", fontSize: "1.15rem" }}>
                          {isInstitution
                            ? `Candidate: ${teacher.name || "Teacher"}`
                            : `Institution: ${inst.institutionName || "Institution"}`}
                        </h3>
                        <p style={{ margin: 0, color: "#475569", fontSize: "0.9rem" }}>
                          Position: <strong>{interview.position || job.title || "Not specified"}</strong>
                          {" · "}
                          Interview ID: <code style={{ fontSize: "0.8rem" }}>{interview._id}</code>
                        </p>
                      </div>

                      <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
                        <span
                          style={{
                            background: getStatusColor(interview),
                            color: "white",
                            padding: "0.35rem 0.8rem",
                            borderRadius: "9999px",
                            fontSize: "0.78rem",
                            fontWeight: 700,
                            textTransform: "uppercase",
                          }}
                        >
                          {getStatusLabel(interview)}
                        </span>
                        {!isInstitution && (
                          <button
                            type="button"
                            onClick={() => setExpandedId(expandedId === interview._id ? null : interview._id)}
                            className="btn btn-secondary btn-sm"
                          >
                            {isExpanded ? "Hide Details" : "View Full Details"}
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Key Dates & Core Metadata */}
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
                        gap: "0.75rem",
                        marginBottom: "1rem",
                        fontSize: "0.88rem",
                        color: "#334155",
                      }}
                    >
                      <div>
                        <strong>Scheduled Date:</strong> {formatDateTime(interview.scheduledDate)}
                      </div>
                      <div>
                        <strong>Created On:</strong> {formatDateTime(interview.createdAt)}
                      </div>
                      <div>
                        <strong>Interviewer:</strong> {interview.interviewerName || "Not specified"}
                      </div>
                      <div>
                        <strong>Meeting Mode:</strong>{" "}
                        {interview.meetingMode === "zoom-external" ? "External Zoom" : "In-App Zoom"} (
                        {interview.interviewType || "zoom"})
                      </div>
                      {interview.completedAt && (
                        <div style={{ color: "#047857" }}>
                          <strong>Completed On:</strong> {formatDateTime(interview.completedAt)}
                        </div>
                      )}
                      {interview.deletedAt && (
                        <div style={{ color: "#b91c1c" }}>
                          <strong>Deleted On:</strong> {formatDateTime(interview.deletedAt)}
                          {interview.deletedBy ? ` (by ${interview.deletedBy})` : ""}
                        </div>
                      )}
                    </div>

                    {/* Full Details Grid (Always visible for Institution, toggleable for Teacher) */}
                    {isExpanded && (
                      <div
                        style={{
                          display: "grid",
                          gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))",
                          gap: "1rem",
                          marginTop: "0.75rem",
                          paddingTop: "0.75rem",
                          borderTop: "1px solid #f1f5f9",
                        }}
                      >
                        {isInstitution ? (
                          <div style={{ background: "#f8fafc", padding: "1rem", borderRadius: "0.5rem" }}>
                            <h4 style={{ margin: "0 0 0.6rem 0", color: "#1e3a8a", fontSize: "0.95rem" }}>
                              👤 Candidate (Teacher) Details
                            </h4>
                            <div style={{ fontSize: "0.86rem", color: "#334155", display: "grid", gap: "0.35rem" }}>
                              <div><strong>Name:</strong> {teacher.name || "Not provided"}</div>
                              <div><strong>Email:</strong> {teacherEmail}</div>
                              <div><strong>Phone:</strong> {teacher.phone || "Not provided"}</div>
                              <div><strong>Location:</strong> {teacherLocation}</div>
                              <div>
                                <strong>Experience:</strong>{" "}
                                {teacher.experience !== undefined && teacher.experience !== null
                                  ? `${teacher.experience} years`
                                  : "Not provided"}
                              </div>
                              <div>
                                <strong>Subjects:</strong>{" "}
                                {teacher.subjects?.length ? teacher.subjects.join(", ") : "Not provided"}
                              </div>
                              <div>
                                <strong>Classes Level:</strong>{" "}
                                {teacher.classesLevel?.length ? teacher.classesLevel.join(", ") : "Not provided"}
                              </div>
                              <div>
                                <strong>Skills:</strong>{" "}
                                {teacher.skills?.length ? teacher.skills.join(", ") : "Not provided"}
                              </div>
                              <div>
                                <strong>Degrees:</strong>{" "}
                                {teacher.degrees?.length
                                  ? teacher.degrees
                                      .map((d) => [d.degree, d.specialization, d.institution, d.year].filter(Boolean).join(" - "))
                                      .join("; ")
                                  : "Not provided"}
                              </div>
                              <div><strong>Expected Salary:</strong> {teacher.expectedSalary || "Not provided"}</div>
                              {teacher.bio && <div><strong>Bio:</strong> {teacher.bio}</div>}
                              {teacher.resumeUrl && (
                                <div style={{ marginTop: "0.25rem" }}>
                                  <a
                                    href={normalizeUrl(teacher.resumeUrl)}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    style={{ color: "#1d4ed8", fontWeight: 600 }}
                                  >
                                    📄 View Candidate Resume
                                  </a>
                                </div>
                              )}
                            </div>
                          </div>
                        ) : (
                          <div style={{ background: "#f8fafc", padding: "1rem", borderRadius: "0.5rem" }}>
                            <h4 style={{ margin: "0 0 0.6rem 0", color: "#1e3a8a", fontSize: "0.95rem" }}>
                              🏫 Institution Details
                            </h4>
                            <div style={{ fontSize: "0.86rem", color: "#334155", display: "grid", gap: "0.35rem" }}>
                              <div><strong>Institution:</strong> {inst.institutionName || "Not provided"}</div>
                              <div><strong>Type:</strong> {inst.type || "Not provided"}</div>
                              <div><strong>Email:</strong> {instEmail}</div>
                              <div><strong>Phone:</strong> {inst.phoneNumber || "Not provided"}</div>
                              <div><strong>Location:</strong> {instLocation}</div>
                              {inst.website && (
                                <div>
                                  <strong>Website:</strong>{" "}
                                  <a href={inst.website} target="_blank" rel="noopener noreferrer">
                                    {inst.website}
                                  </a>
                                </div>
                              )}
                            </div>
                          </div>
                        )}

                        <div style={{ background: "#f8fafc", padding: "1rem", borderRadius: "0.5rem" }}>
                          <h4 style={{ margin: "0 0 0.6rem 0", color: "#1e3a8a", fontSize: "0.95rem" }}>
                            💼 Job, Meeting & Outcome Details
                          </h4>
                          <div style={{ fontSize: "0.86rem", color: "#334155", display: "grid", gap: "0.35rem" }}>
                            <div><strong>Job Title:</strong> {job.title || interview.position || "Not specified"}</div>
                            <div><strong>Subject:</strong> {job.subject || "Not specified"}</div>
                            <div>
                              <strong>Employment Type:</strong>{" "}
                              {job.employmentType || job.jobType || "Not specified"}
                            </div>
                            <div><strong>Salary:</strong> {formatSalary(job)}</div>
                            <div>
                              <strong>Job Location:</strong>{" "}
                              {[job.location, job.city, job.state].filter(Boolean).join(", ") || "Not specified"}
                            </div>
                            <div><strong>Zoom Meeting ID:</strong> {interview.zoomMeetingId || "N/A"}</div>
                            <div><strong>Zoom URL:</strong> {interview.zoomJoinUrl || "N/A"}</div>
                            <div><strong>Notes:</strong> {interview.notes || "No notes"}</div>
                            <div><strong>Feedback:</strong> {interview.feedback || "No feedback recorded"}</div>
                            {interview.rating !== null && interview.rating !== undefined && (
                              <div><strong>Rating:</strong> {interview.rating} / 5</div>
                            )}
                            {interview.recordingUrl && (
                              <div style={{ marginTop: "0.25rem" }}>
                                <a
                                  href={normalizeUrl(interview.recordingUrl)}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  style={{ color: "#1d4ed8", fontWeight: 600 }}
                                >
                                  🎬 View Recording
                                </a>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Database Activity Timeline */}
                    {isExpanded && (
                      <div
                        style={{
                          marginTop: "0.9rem",
                          padding: "0.85rem 1rem",
                          background: "#f1f5f9",
                          borderRadius: "0.5rem",
                        }}
                      >
                        <strong style={{ fontSize: "0.85rem", color: "#0f172a", display: "block", marginBottom: "0.4rem" }}>
                          🕒 Saved Database Timeline
                        </strong>
                        {historyEvents.length > 0 ? (
                          <ul style={{ margin: 0, paddingLeft: "1.1rem", fontSize: "0.82rem", color: "#334155" }}>
                            {historyEvents.map((ev, idx) => (
                              <li key={idx} style={{ marginBottom: "0.2rem" }}>
                                <strong style={{ textTransform: "capitalize" }}>{ev.action}</strong>
                                {ev.status ? ` (${ev.status})` : ""}
                                {ev.actorRole ? ` by ${ev.actorRole}` : ""}
                                {ev.note ? ` — ${ev.note}` : ""} · {formatDateTime(ev.timestamp)}
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <div style={{ fontSize: "0.82rem", color: "#475569" }}>
                            Scheduled on {formatDateTime(interview.createdAt)} · Last updated{" "}
                            {formatDateTime(interview.updatedAt)}
                            {interview.deletedAt ? ` · Deleted on ${formatDateTime(interview.deletedAt)}` : ""}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </section>
    </div>
  )
}
