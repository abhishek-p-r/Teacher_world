"use client"

import { useState, useEffect } from "react"
import { useParams, Link, useNavigate } from "react-router-dom"
import { MapPin, DollarSign, Briefcase, Heart, Share2, ArrowLeft } from "lucide-react"
import axios from "axios"
import Logo from "../components/Logo"

import { API_URL } from "../config/api"

export default function JobDetail() {
  const { id } = useParams()
  const navigate = useNavigate()
  const [job, setJob] = useState(null)
  const [loading, setLoading] = useState(true)
  const [applied, setApplied] = useState(false)
  const [applying, setApplying] = useState(false)
  const [saved, setSaved] = useState(false)
  const [currentLocation, setCurrentLocation] = useState("Loading...")
  const token = localStorage.getItem("accessToken")

  useEffect(() => {
    fetchJobDetail()
    checkIfAlreadyApplied()
    getCurrentLocation()
  }, [id])

  const checkIfAlreadyApplied = async () => {
    if (!token) return
    try {
      const user = JSON.parse(localStorage.getItem("user") || "{}")
      if (user.role && user.role !== "teacher") return
      const res = await axios.get(`${API_URL}/applications/my-applications`, {
        headers: { Authorization: `Bearer ${token}` },
      })
      const list = Array.isArray(res.data) ? res.data : []
      const existing = list.find((app) => String(app.jobId?._id || app.jobId) === String(id))
      if (existing) {
        setApplied(true)
      }
    } catch (_) {
      // ignore
    }
  }

  const getCurrentLocation = () => {
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        async (position) => {
          const { latitude, longitude } = position.coords
          try {
            // Use a free geocoding API to get city name
            const response = await fetch(`https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${latitude}&longitude=${longitude}&localityLanguage=en`)
            const data = await response.json()
            const city = data.city || data.locality || "Mumbai"
            const country = data.countryName || "India"
            setCurrentLocation(`${city}, ${country}`)
          } catch (error) {
            console.error("Error fetching location name:", error)
            setCurrentLocation("Mumbai, India") // Fallback
          }
        },
        (error) => {
          console.error("Error getting location:", error)
          setCurrentLocation("Mumbai, India") // Fallback
        }
      )
    } else {
      setCurrentLocation("Mumbai, India") // Fallback if geolocation not supported
    }
  }

  const fetchJobDetail = async () => {
    try {
      const response = await axios.get(`${API_URL}/jobs/${id}`)
      setJob(response.data)
    } catch (error) {
      console.error("Failed to fetch job:", error)
      setJob(null)
    } finally {
      setLoading(false)
    }
  }

  const handleApply = async () => {
    if (applied || applying) return

    if (!token) {
      localStorage.setItem("redirectAfterLogin", `/jobs/${id}`)
      alert("Please login first")
      navigate("/login-teacher")
      return
    }

    setApplying(true)
    try {
      await axios.post(`${API_URL}/applications`, { jobId: id }, { headers: { Authorization: `Bearer ${token}` } })
      setApplied(true)
      alert("Application submitted successfully!")
    } catch (error) {
      console.error("Failed to apply:", error)
      const errMsg = error.response?.data?.message || ""
      if (error.response?.data?.alreadyApplied || /already applied/i.test(errMsg)) {
        setApplied(true)
        alert("You have already applied for this job.")
      } else {
        alert(errMsg || "Failed to submit application")
      }
    } finally {
      setApplying(false)
    }
  }

  const handleSave = async () => {
    if (!token) {
      alert("Please login first")
      return
    }
    setSaved(!saved)
  }

  if (loading) {
    return (
      <div className="container" style={{ padding: "2rem" }}>
        <p>Loading job details...</p>
      </div>
    )
  }

  if (!job) {
    return (
      <div className="container" style={{ padding: "2rem", textAlign: "center" }}>
        <h2>Job Not Available</h2>
        <p style={{ color: "#666", marginBottom: "1rem" }}>This job or institution has been removed.</p>
        <Link to="/jobs" className="btn btn-primary btn-sm">Back to Browse Jobs</Link>
      </div>
    )
  }

  const isJobActive =
    job.canApply !== undefined
      ? job.canApply
      : job.status === "active" && job.institutionId?.status !== "inactive"

  const salaryDisplay =
    job.salaryRange ||
    (job.salary?.min ? `₹${job.salary.min}${job.salary.max ? ` - ₹${job.salary.max}` : ""}` : "Not specified")

  const rawExp = job.experienceRequired ?? job.minExperience
  const experienceDisplay =
    rawExp !== undefined && rawExp !== null && String(rawExp).trim() !== ""
      ? (/year|yr/i.test(String(rawExp)) ? String(rawExp) : `${rawExp} years`)
      : "Not specified"

  const postedDisplay =
    job.posted || (job.createdAt ? new Date(job.createdAt).toLocaleDateString() : "")

  const benefitsList = Array.isArray(job.benefits) && job.benefits.length > 0 ? job.benefits : job.perks || []

  return (
    <div>
      <nav className="navbar">
        <div className="container flex justify-between">
          <Link to="/" className="navbar-brand" style={{ textDecoration: "none" }}>
            <Logo />
          </Link>
          <Link to="/jobs" className="btn btn-secondary btn-sm">
            <ArrowLeft size={18} /> Back to Jobs
          </Link>
        </div>
      </nav>

      <section style={{ padding: "2rem 0" }}>
        <div className="container">
          <div className="grid" style={{ gridTemplateColumns: "1fr 320px", gap: "2rem" }}>
            <div>
              {/* Job Header */}
              <div className="card" style={{ marginBottom: "2rem" }}>
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "start",
                    marginBottom: "1.5rem",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: "1rem" }}>
                    {job.institutionId?.photo && (
                      <img
                        src={`${API_URL.replace('/api', '')}${job.institutionId.photo}`}
                        alt={job.institutionId?.institutionName || 'Institution'}
                        style={{
                          width: "60px",
                          height: "60px",
                          borderRadius: "50%",
                          objectFit: "cover",
                        }}
                      />
                    )}
                    <div>
                      <h1 style={{ marginBottom: "0.5rem" }}>{job.title}</h1>
                      <p style={{ fontSize: "1.125rem", color: "#666" }}>{job.institutionId?.institutionName}</p>
                      <div style={{ display: "flex", alignItems: "center", gap: "1rem", marginTop: "0.5rem" }}>
                        <span style={{ display: "flex", alignItems: "center", gap: "0.25rem", color: "#666" }}>
                          ⭐ {job.institutionRating || 0} ({job.employeeCount || 0} employees)
                        </span>
                      </div>
                    </div>
                  </div>
                  <div style={{ display: "flex", gap: "0.5rem" }}>
                    <button
                      onClick={handleSave}
                      style={{
                        background: saved ? "#ff6b6b" : "#f0f0f0",
                        color: saved ? "white" : "#666",
                        border: "none",
                        padding: "0.5rem 1rem",
                        borderRadius: "0.5rem",
                        cursor: "pointer",
                        display: "flex",
                        alignItems: "center",
                        gap: "0.5rem",
                      }}
                    >
                      <Heart size={18} />
                    </button>
                    <button
                      style={{
                        background: "#f0f0f0",
                        color: "#666",
                        border: "none",
                        padding: "0.5rem 1rem",
                        borderRadius: "0.5rem",
                        cursor: "pointer",
                        display: "flex",
                        alignItems: "center",
                        gap: "0.5rem",
                      }}
                    >
                      <Share2 size={18} />
                    </button>
                  </div>
                </div>

                <div style={{ display: "flex", gap: "2rem", marginBottom: "2rem", flexWrap: "wrap" }}>
                  <span style={{ display: "flex", alignItems: "center", gap: "0.5rem", color: "#666" }}>
                    <MapPin size={20} /> {job.location || job.city || "Not specified"}
                  </span>
                  <span style={{ display: "flex", alignItems: "center", gap: "0.5rem", color: "#666" }}>
                    <DollarSign size={20} /> {salaryDisplay}
                  </span>
                  <span style={{ display: "flex", alignItems: "center", gap: "0.5rem", color: "#666" }}>
                    <Briefcase size={20} /> {job.employmentType || job.jobType || "full-time"}
                  </span>
                  <span style={{ color: "#999", fontSize: "0.875rem" }}>
                    {postedDisplay ? `Posted ${postedDisplay}` : ""}
                  </span>
                </div>
              </div>

              {/* Description */}
              <div className="card" style={{ marginBottom: "2rem" }}>
                <h3 style={{ marginBottom: "1rem" }}>About this role</h3>
                <p style={{ lineHeight: "1.6", color: "#555" }}>{job.description}</p>
              </div>

              {/* Responsibilities */}
              {job.responsibilities && job.responsibilities.length > 0 && (
                <div className="card" style={{ marginBottom: "2rem" }}>
                  <h3 style={{ marginBottom: "1rem" }}>Your Responsibilities</h3>
                  <ul style={{ lineHeight: "1.8" }}>
                    {job.responsibilities.map((resp, idx) => (
                      <li key={idx} style={{ marginBottom: "0.5rem", color: "#555" }}>
                        ✓ {resp}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Requirements */}
              {job.requirements && job.requirements.length > 0 && (
                <div className="card" style={{ marginBottom: "2rem" }}>
                  <h3 style={{ marginBottom: "1rem" }}>What we're looking for</h3>
                  <ul style={{ lineHeight: "1.8" }}>
                    {job.requirements.map((req, idx) => (
                      <li key={idx} style={{ marginBottom: "0.5rem", color: "#555" }}>
                        ✓ {req}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Perks */}
              {benefitsList.length > 0 && (
                <div className="card" style={{ marginBottom: "2rem" }}>
                  <h3 style={{ marginBottom: "1rem" }}>Benefits & Perks</h3>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "1rem" }}>
                    {benefitsList.map((perk, idx) => (
                      <div key={idx} style={{ display: "flex", alignItems: "center", gap: "0.5rem", color: "#555" }}>
                        <span>💼</span> {perk}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* About Institution */}
              <div className="card">
                <h3 style={{ marginBottom: "1rem" }}>About {job.institutionId?.institutionName}</h3>
                <p style={{ lineHeight: "1.6", color: "#555", marginBottom: "1rem" }}>
                  {job.institutionId?.description || "A leading educational institution committed to excellence"}
                </p>
              </div>
            </div>

            {/* Sidebar */}
            <div>
              <div className="card" style={{ position: "sticky", top: "100px" }}>
                <div style={{ marginBottom: "1.5rem", paddingBottom: "1.5rem", borderBottom: "1px solid #e0e0e0" }}>
                  <p style={{ fontSize: "0.875rem", color: "#999", marginBottom: "0.5rem" }}>Experience Required</p>
                  <p style={{ fontWeight: "600", fontSize: "1.125rem" }}>{experienceDisplay}</p>
                </div>

                <div style={{ marginBottom: "1.5rem", paddingBottom: "1.5rem", borderBottom: "1px solid #e0e0e0" }}>
                  <p style={{ fontSize: "0.875rem", color: "#999", marginBottom: "0.5rem" }}>Salary</p>
                  <p style={{ fontWeight: "600", fontSize: "1.125rem" }}>{salaryDisplay}</p>
                </div>

                <div style={{ marginBottom: "1.5rem", paddingBottom: "1.5rem", borderBottom: "1px solid #e0e0e0" }}>
                  <p style={{ fontSize: "0.875rem", color: "#999", marginBottom: "0.5rem" }}>Employment Type</p>
                  <p style={{ fontWeight: "600", textTransform: "capitalize" }}>{job.employmentType || job.jobType || "full-time"}</p>
                </div>

                {isJobActive ? (
                  <button
                    onClick={handleApply}
                    disabled={applied || applying}
                    className="btn btn-primary"
                    style={{
                      width: "100%",
                      justifyContent: "center",
                      marginBottom: "1rem",
                      opacity: applied || applying ? 0.6 : 1,
                      cursor: applied || applying ? "not-allowed" : "pointer",
                    }}
                  >
                    {applied ? "✓ Applied" : applying ? "Submitting..." : "Apply Now"}
                  </button>
                ) : (
                  <div
                    style={{
                      padding: "0.75rem",
                      borderRadius: "0.5rem",
                      background: "#f1f5f9",
                      color: "#475569",
                      textAlign: "center",
                      fontWeight: "600",
                      marginBottom: "1rem",
                    }}
                  >
                    Not Active — Applications Closed
                  </div>
                )}

                {isJobActive && !token && (
                  <p style={{ fontSize: "0.875rem", color: "#666", textAlign: "center" }}>
                    <Link to="/login-teacher" style={{ color: "#1a5490", textDecoration: "none", fontWeight: "600" }}>
                      Login to apply
                    </Link>
                  </p>
                )}

                <p style={{ fontSize: "0.875rem", color: "#999", marginTop: "1rem", textAlign: "center" }}>
                  {postedDisplay ? `Posted ${postedDisplay}` : ""}
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  )
}
