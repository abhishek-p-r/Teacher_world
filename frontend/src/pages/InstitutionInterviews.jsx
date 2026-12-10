"use client"

import { useState, useEffect } from "react"
import { Link, useNavigate } from "react-router-dom"
import axios from "axios"
import Logo from "../components/Logo"

import { API_URL, BASE_URL as BACKEND_URL } from "../config/api"


const normalizeUrl = (url) => {
  if (!url) return null
  if (/^https?:\/\//i.test(url)) return url
  const base = API_URL.replace(/\/api\/?$/i, "")
  if (url.startsWith("/")) return `${base}${url}`
  return `${base}/${url}`
}

const styles = {
  container: {
    minHeight: '100vh',
    background: '#f9fafb',
    padding: '24px',
  },
  maxWidth: {
    maxWidth: '1152px',
    margin: '0 auto',
  },
  header: {
    marginBottom: '32px',
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: '16px',
  },
  title: {
    fontSize: '36px',
    fontWeight: 'bold',
    color: '#1a5490',
    marginBottom: '8px',
  },
  subtitle: {
    color: '#4b5563',
  },
  navLinks: {
    display: 'flex',
    gap: '1rem',
  },
  navLink: {
    color: '#1a5490',
    textDecoration: 'underline',
    cursor: 'pointer',
    fontWeight: 'bold',
  },
  errorContainer: {
    backgroundColor: '#fee2e2',
    color: '#991b1b',
    padding: '16px',
    borderRadius: '8px',
    marginBottom: '16px',
    border: '1px solid #fecaca',
  },
  dashboardButton: {
    marginBottom: '16px',
    backgroundColor: '#2563eb',
    color: 'white',
    border: 'none',
    padding: '10px 16px',
    borderRadius: '6px',
    cursor: 'pointer',
    fontWeight: 'bold',
    fontSize: '14px',
  }
};

export default function InstitutionInterviews() {
  const [interviews, setInterviews] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [deletingId, setDeletingId] = useState(null)
  const token = localStorage.getItem("accessToken")
  const navigate = useNavigate()

  useEffect(() => {
    if (!token) {
      navigate("/login")
      return
    }
    fetchInterviews()
  }, [token])

  const fetchInterviews = async () => {
    try {
      setLoading(true)
      setError(null)
      const response = await axios.get(`${API_URL}/interviews`, {
        headers: { Authorization: `Bearer ${token}` },
      })
      setInterviews(response.data || [])
    } catch (error) {
      const message = error.response?.data?.message || error.message || "Failed to fetch interviews"
      setError(message)
      console.error("Interviews fetch error:", error)
    } finally {
      setLoading(false)
    }
  }

  const handleDeleteInterview = async (interviewId) => {
    if (!window.confirm("Are you sure you want to delete this interview?")) return

    try {
      setDeletingId(interviewId)
      const response = await axios.delete(`${API_URL}/interviews/${interviewId}`, {
        headers: { Authorization: `Bearer ${token}` },
      })
      const updatedInterview = response.data?.interview
      setInterviews((prev) =>
        prev.map((item) =>
          item._id === interviewId
            ? {
                ...item,
                ...(updatedInterview || {}),
                status: updatedInterview?.status || "cancelled",
                deletedAt: updatedInterview?.deletedAt || new Date().toISOString(),
              }
            : item
        )
      )
    } catch (err) {
      const message = err.response?.data?.message || err.message || "Failed to delete interview"
      alert(message)
      console.error("Delete interview error:", err)
    } finally {
      setDeletingId(null)
    }
  }

  const getStatusColor = (status) => {
    const colors = {
      pending: "#f39c12",
      accepted: "#27ae60",
      rejected: "#e74c3c",
      rescheduled: "#9b59b6",
      completed: "#2ecc71",
      cancelled: "#e74c3c",
    }
    return colors[status] || "#666"
  }

  const getStatusLabel = (status) => {
    const labels = {
      pending: "Pending",
      accepted: "Accepted",
      rejected: "Rejected",
      rescheduled: "Rescheduled",
      completed: "Completed",
      cancelled: "Cancelled",
    }
    return labels[status] || status
  }

  const isLiveInterview = (scheduledDate) => {
    const now = new Date()
    const interviewTime = new Date(scheduledDate)
    const timeDiff = Math.abs(now - interviewTime)
    // Consider live if within 30 minutes before or after
    return timeDiff <= 30 * 60 * 1000
  }

  const isActiveInterview = (interview) =>
    !interview.deletedAt &&
    ["accepted", "scheduled", "pending", "rescheduled"].includes(interview.status)

  const liveInterviews = interviews.filter(
    (interview) => isLiveInterview(interview.scheduledDate) && isActiveInterview(interview)
  )
  const upcomingInterviews = interviews.filter(
    (interview) => !isLiveInterview(interview.scheduledDate) && isActiveInterview(interview)
  )
  const historyInterviews = interviews.filter((interview) => !isActiveInterview(interview))

  return (
    <div style={{ background: "#f9fafb", minHeight: "100vh" }}>
      <nav className="navbar">
        <div className="container flex justify-between">
          <Link to="/" className="navbar-brand" style={{ textDecoration: "none" }}>
            <Logo />
          </Link>
          <div className="flex gap-2">
            <Link to="/dashboard/institution" className="btn btn-primary btn-sm">
              Back to Dashboard
            </Link>
            <Link to="/institution/applications" className="btn btn-secondary btn-sm">
              Applications
            </Link>
            <button
              onClick={() => {
                localStorage.removeItem("accessToken")
                localStorage.removeItem("user")
                localStorage.removeItem("teacherProfile")
                navigate("/login")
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
          <h1 style={{ marginBottom: "1rem", color: "#333" }}>Interview Management</h1>
          <p style={{ color: "#666", marginBottom: "2rem" }}>
            Manage and monitor scheduled interviews with teachers. Track live interviews and view recordings.
          </p>

          <>
            {/* Live Interview Section */}
            {liveInterviews.length > 0 && (
              <div className="card" style={{ background: "#fff3cd", border: "1px solid #ffeaa7", marginBottom: "2rem" }}>
                <h3 style={{ marginBottom: "1rem", color: "#856404", display: "flex", alignItems: "center", gap: "0.5rem" }}>
                  🔴 Live Interviews in Progress
                </h3>
                <p style={{ color: "#856404", marginBottom: "1rem", fontSize: "0.9rem" }}>
                  These interviews are currently live or starting soon. You can join the meetings below.
                </p>
                <div
                  className="grid"
                  style={{ gridTemplateColumns: "repeat(auto-fill, minmax(350px, 1fr))", gap: "1rem" }}
                >
                  {liveInterviews.map((interview) => (
                    <div key={interview._id} className="card" style={{ background: "white", border: "2px solid #dc3545" }}>
                      <div style={{ marginBottom: "1rem" }}>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "0.5rem" }}>
                          <h4 style={{ margin: "0", color: "#333", fontSize: "1.1rem" }}>
                            Live Interview with {interview.teacher?.name || interview.teacherId?.name || "Teacher"}
                          </h4>
                          <span
                            style={{
                              background: "#dc3545",
                              color: "white",
                              padding: "0.375rem 0.75rem",
                              borderRadius: "9999px",
                              fontSize: "0.75rem",
                              fontWeight: "bold",
                              textTransform: "capitalize",
                              animation: "pulse 2s infinite",
                            }}
                          >
                            LIVE
                          </span>
                        </div>
                        <p style={{ color: "#666", fontSize: "0.875rem", margin: "0.25rem 0" }}>
                          Position: {interview.position || "Not specified"}
                        </p>
                        <p style={{ color: "#666", fontSize: "0.875rem", margin: "0.25rem 0" }}>
                          Scheduled: {new Date(interview.scheduledDate).toLocaleString()}
                        </p>
                        {interview.interviewerName && (
                          <p style={{ color: "#666", fontSize: "0.875rem", margin: "0.25rem 0" }}>
                            Interviewer: {interview.interviewerName}
                          </p>
                        )}
                      </div>

                      {interview.notes && (
                        <div style={{ marginBottom: "1rem", padding: "0.75rem", background: "#f8f9fa", borderRadius: "0.5rem" }}>
                          <p style={{ color: "#666", fontSize: "0.875rem", margin: "0", fontStyle: "italic" }}>
                            Notes: {interview.notes}
                          </p>
                        </div>
                      )}

                      <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
                        <Link
                          to={`/zoom/${interview._id}`}
                          className="btn btn-primary"
                          style={{ fontSize: "0.875rem", flex: 1, textAlign: "center", background: "#dc3545", borderColor: "#dc3545" }}
                        >
                          🎥 Join Zoom Meeting
                        </Link>
                        {interview.zoomJoinUrl && /^https?:\/\//i.test(interview.zoomJoinUrl) && (
                          <a
                            href={interview.zoomJoinUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="btn btn-secondary"
                            style={{ fontSize: "0.875rem", flex: 1, textAlign: "center" }}
                          >
                            External Zoom Link
                          </a>
                        )}
                        {interview.recordingUrl && (
                          <a
                            href={normalizeUrl(interview.recordingUrl)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="btn btn-secondary"
                            style={{ fontSize: "0.875rem", flex: 1, textAlign: "center" }}
                          >
                            View Recording
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => handleDeleteInterview(interview._id)}
                          disabled={deletingId === interview._id}
                          className="btn"
                          style={{
                            fontSize: "0.875rem",
                            background: "#ef4444",
                            color: "white",
                            border: "none",
                            cursor: deletingId === interview._id ? "not-allowed" : "pointer",
                            opacity: deletingId === interview._id ? 0.7 : 1,
                          }}
                        >
                          {deletingId === interview._id ? "Deleting..." : "🗑️ Delete"}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {loading && (
              <div className="card text-center" style={{ background: "white", padding: "3rem" }}>
                <div style={{ fontSize: "3rem", marginBottom: "1rem", animation: "pulse 2s infinite" }}>🎥</div>
                <p style={{ color: "#666" }}>Loading interviews...</p>
              </div>
            )}

            {error && (
              <div className="card text-center" style={{ background: "white", padding: "3rem" }}>
                <div style={{ fontSize: "3rem", marginBottom: "1rem" }}>⚠️</div>
                <p style={{ color: "#e74c3c", marginBottom: "1rem" }}>{error}</p>
                <button onClick={fetchInterviews} className="btn btn-primary">
                  Try Again
                </button>
              </div>
            )}

            {!loading && !error && liveInterviews.length === 0 && upcomingInterviews.length === 0 && (
              <div className="card text-center" style={{ background: "white", padding: "3rem" }}>
                <div style={{ fontSize: "4rem", marginBottom: "1rem" }}>🎥</div>
                <h3 style={{ marginBottom: "1rem", color: "#333" }}>No Interviews Scheduled</h3>
                <p style={{ color: "#666", marginBottom: "2rem" }}>
                  You haven't scheduled any interviews yet. Review applications and schedule interviews with qualified candidates.
                </p>
                <Link to="/institution/applications" className="btn btn-primary">
                  View Applications
                </Link>
              </div>
            )}

            {!loading && !error && upcomingInterviews.length > 0 && (
              <div>
                <h3 style={{ marginBottom: "1rem", color: "#333" }}>Scheduled Interviews</h3>
                <div
                  className="grid"
                  style={{ gridTemplateColumns: "repeat(auto-fill, minmax(350px, 1fr))", gap: "1.5rem" }}
                >
                  {upcomingInterviews.map((interview) => (
                    <div key={interview._id} className="card" style={{ background: "white" }}>
                      <div style={{ marginBottom: "1rem" }}>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "0.5rem" }}>
                          <h4 style={{ margin: "0", color: "#333", fontSize: "1.1rem" }}>
                            Interview with {interview.teacher?.name || interview.teacherId?.name || "Teacher"}
                          </h4>
                          <span
                            style={{
                              background: getStatusColor(interview.status),
                              color: "white",
                              padding: "0.375rem 0.75rem",
                              borderRadius: "9999px",
                              fontSize: "0.75rem",
                              fontWeight: "bold",
                              textTransform: "capitalize",
                            }}
                          >
                            {getStatusLabel(interview.status)}
                          </span>
                        </div>
                        <p style={{ color: "#666", fontSize: "0.875rem", margin: "0.25rem 0" }}>
                          Position: {interview.position || "Not specified"}
                        </p>
                        <p style={{ color: "#666", fontSize: "0.875rem", margin: "0.25rem 0" }}>
                          Scheduled: {new Date(interview.scheduledDate).toLocaleString()}
                        </p>
                        {interview.interviewerName && (
                          <p style={{ color: "#666", fontSize: "0.875rem", margin: "0.25rem 0" }}>
                            Interviewer: {interview.interviewerName}
                          </p>
                        )}
                      </div>

                      {interview.notes && (
                        <div style={{ marginBottom: "1rem", padding: "0.75rem", background: "#f8f9fa", borderRadius: "0.5rem" }}>
                          <p style={{ color: "#666", fontSize: "0.875rem", margin: "0", fontStyle: "italic" }}>
                            Notes: {interview.notes}
                          </p>
                        </div>
                      )}

                      <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
                        {["accepted", "scheduled", "pending", "rescheduled"].includes(interview.status) && (
                          <Link
                            to={`/zoom/${interview._id}`}
                            className="btn btn-primary"
                            style={{ fontSize: "0.875rem", flex: 1, textAlign: "center" }}
                          >
                            🎥 Join Zoom Meeting
                          </Link>
                        )}
                        {interview.zoomJoinUrl && /^https?:\/\//i.test(interview.zoomJoinUrl) && (
                          <a
                            href={interview.zoomJoinUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="btn btn-outline"
                            style={{ fontSize: "0.875rem", flex: 1, textAlign: "center" }}
                          >
                            External Link
                          </a>
                        )}
                        {interview.recordingUrl && (
                          <a
                            href={normalizeUrl(interview.recordingUrl)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="btn btn-secondary"
                            style={{ fontSize: "0.875rem", flex: 1, textAlign: "center" }}
                          >
                            View Recording
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => handleDeleteInterview(interview._id)}
                          disabled={deletingId === interview._id}
                          className="btn"
                          style={{
                            fontSize: "0.875rem",
                            background: "#ef4444",
                            color: "white",
                            border: "none",
                            cursor: deletingId === interview._id ? "not-allowed" : "pointer",
                            opacity: deletingId === interview._id ? 0.7 : 1,
                          }}
                        >
                          {deletingId === interview._id ? "Deleting..." : "🗑️ Delete"}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
            {!loading && !error && historyInterviews.length > 0 && (
              <div style={{ marginTop: "2.5rem" }}>
                <h3 style={{ marginBottom: "1rem", color: "#333" }}>Interview History</h3>
                <div
                  className="grid"
                  style={{ gridTemplateColumns: "repeat(auto-fill, minmax(350px, 1fr))", gap: "1.5rem" }}
                >
                  {historyInterviews.map((interview) => (
                    <div key={interview._id} className="card" style={{ background: "#f8fafc", border: "1px solid #e2e8f0" }}>
                      <div style={{ marginBottom: "1rem" }}>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "0.5rem" }}>
                          <h4 style={{ margin: "0", color: "#333", fontSize: "1.1rem" }}>
                            Interview with {interview.teacher?.name || interview.teacherId?.name || "Teacher"}
                          </h4>
                          <span
                            style={{
                              background: getStatusColor(interview.status),
                              color: "white",
                              padding: "0.375rem 0.75rem",
                              borderRadius: "9999px",
                              fontSize: "0.75rem",
                              fontWeight: "bold",
                              textTransform: "capitalize",
                            }}
                          >
                            {interview.deletedAt ? "Deleted" : getStatusLabel(interview.status)}
                          </span>
                        </div>
                        <p style={{ color: "#666", fontSize: "0.875rem", margin: "0.25rem 0" }}>
                          Position: {interview.position || "Not specified"}
                        </p>
                        <p style={{ color: "#666", fontSize: "0.875rem", margin: "0.25rem 0" }}>
                          Scheduled: {new Date(interview.scheduledDate).toLocaleString()}
                        </p>
                        {interview.interviewerName && (
                          <p style={{ color: "#666", fontSize: "0.875rem", margin: "0.25rem 0" }}>
                            Interviewer: {interview.interviewerName}
                          </p>
                        )}
                        {interview.deletedAt && (
                          <p style={{ color: "#b91c1c", fontSize: "0.8rem", margin: "0.25rem 0" }}>
                            Deleted on: {new Date(interview.deletedAt).toLocaleString()}
                          </p>
                        )}
                      </div>

                      {interview.notes && (
                        <div style={{ padding: "0.75rem", background: "white", borderRadius: "0.5rem" }}>
                          <p style={{ color: "#666", fontSize: "0.875rem", margin: "0", fontStyle: "italic" }}>
                            Notes: {interview.notes}
                          </p>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        </div>
      </section>
    </div>
  )
}
