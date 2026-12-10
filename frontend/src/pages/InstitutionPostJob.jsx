"use client"

import { useState } from "react"
import { Link, useNavigate } from "react-router-dom"
import { ArrowLeft, MapPin } from "lucide-react"
import axios from "axios"
import Logo from "../components/Logo"
import KarnatakaMap from "../components/KarnatakaMap"

import { API_URL } from "../config/api"
import { getAuthToken, refreshAccessToken } from "../lib/auth"

export default function InstitutionPostJob() {
  const navigate = useNavigate()
  const [formData, setFormData] = useState({
    title: "",
    description: "",
    subject: "",
    qualifications: "",
    responsibilities: "",
    requirements: "",
    benefits: "",
    experienceRequired: "",
    jobType: "full-time",
    salaryRange: "",
    city: "",
    state: "",
    pinCode: "",
    location: "",
    startDate: "",
    deadline: "",
    employmentType: "full-time",
    status: "active",
    institutionRating: "",
    employeeCount: "",
    latitude: "",
    longitude: "",
  })

  const fetchLocationFromPinCode = async (pin) => {
    if (!pin || pin.length !== 6) return
    try {
      const response = await fetch(`https://api.postalpincode.in/pincode/${pin}`)
      const data = await response.json()
      if (data[0]?.Status === "Success" && data[0]?.PostOffice?.length > 0) {
        const postOffice = data[0].PostOffice[0]
        setFormData((prev) => ({
          ...prev,
          city: postOffice.District || prev.city,
          state: postOffice.State || prev.state,
        }))
      }
    } catch (error) {
      console.error("Failed to fetch location from pinCode:", error)
    }
  }

  const handlePinCodeChange = (value) => {
    setFormData((prev) => ({ ...prev, pinCode: value }))
    if (value.length === 6) {
      fetchLocationFromPinCode(value)
    }
  }
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")

  const handleChange = (field, value) => {
    setFormData((prev) => ({ ...prev, [field]: value }))
    if (error) setError("")
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    setError("")

    let currentUser = null
    try {
      currentUser = JSON.parse(localStorage.getItem("user") || "null")
    } catch (_) {
      currentUser = null
    }
    if (!currentUser || currentUser.role !== "institution") {
      setError("Only institution accounts can post jobs. Please sign in with an institution account.")
      return
    }

    let token = getAuthToken()
    if (!token) {
      setError("Your session has expired. Please log in again.")
      navigate("/login-institution")
      return
    }

    setLoading(true)

    try {
      const payload = { ...formData }

      const hasLat = payload.latitude !== undefined && payload.latitude !== null && String(payload.latitude).trim() !== ""
      const hasLng = payload.longitude !== undefined && payload.longitude !== null && String(payload.longitude).trim() !== ""

      if (hasLat) {
        const parsedLat = Number.parseFloat(payload.latitude)
        if (!Number.isFinite(parsedLat) || parsedLat < -90 || parsedLat > 90) {
          setError("Please enter a valid numeric latitude (-90 to 90).")
          setLoading(false)
          return
        }
        payload.latitude = parsedLat
      }

      if (hasLng) {
        const parsedLng = Number.parseFloat(payload.longitude)
        if (!Number.isFinite(parsedLng) || parsedLng < -180 || parsedLng > 180) {
          setError("Please enter a valid numeric longitude (-180 to 180).")
          setLoading(false)
          return
        }
        payload.longitude = parsedLng
      }

      // If missing, try quick geolocation/geocoding before requiring manual/map input
      const getPosition = () =>
        new Promise((resolve, reject) => {
          if (!navigator.geolocation) return reject(new Error("Geolocation not supported"))
          navigator.geolocation.getCurrentPosition(
            (pos) => resolve(pos.coords),
            (err) => reject(err),
            { enableHighAccuracy: false, timeout: 4000 }
          )
        })

      const geocodeFromAddress = async (pin, city, state) => {
        try {
          const parts = [pin, city, state].filter(Boolean).join(" ")
          if (!parts) return null
          const url = `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(parts)}&limit=1`
          const res = await fetch(url, { headers: { "Accept-Language": "en" } })
          if (!res.ok) return null
          const results = await res.json()
          if (!results || results.length === 0) return null
          const r = results[0]
          const lat = Number.parseFloat(r.lat)
          const lng = Number.parseFloat(r.lon)
          if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null
          return { latitude: lat, longitude: lng }
        } catch (e) {
          return null
        }
      }

      if (!hasLat || !hasLng) {
        let coords = null
        try {
          coords = await getPosition()
        } catch (err) {
          // ignore and try geocode
        }

        if (coords && Number.isFinite(coords.latitude) && Number.isFinite(coords.longitude)) {
          payload.latitude = coords.latitude
          payload.longitude = coords.longitude
        } else {
          const geo = await geocodeFromAddress(payload.pinCode, payload.city, payload.state)
          if (geo) {
            payload.latitude = geo.latitude
            payload.longitude = geo.longitude
          } else {
            setError("Latitude and Longitude are required. Please click on the map or enter them manually.")
            setLoading(false)
            return
          }
        }
      }

      const postWithToken = (authToken) =>
        axios.post(`${API_URL}/jobs`, payload, {
          headers: { Authorization: `Bearer ${authToken}` },
        })

      try {
        await postWithToken(token)
      } catch (postErr) {
        const status = postErr.response?.status
        if (status === 401 || status === 403) {
          const refreshed = await refreshAccessToken()
          if (refreshed) {
            await postWithToken(refreshed)
          } else {
            throw postErr
          }
        } else {
          throw postErr
        }
      }

      alert("Job posted successfully!")
      navigate("/dashboard/institution")
    } catch (error) {
      console.error("Failed to post job:", error)
      const msg = error.response?.data?.message || error.message || "Failed to post job"
      setError(msg)
      alert(msg)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div>
      <nav className="navbar">
        <div className="container flex justify-between">
          <Link to="/" className="navbar-brand" style={{ textDecoration: "none" }}>
            <Logo />
          </Link>
          <Link to="/dashboard/institution" className="btn btn-secondary btn-sm">
            <ArrowLeft size={18} /> Back to Dashboard
          </Link>
        </div>
      </nav>

  <section style={{ padding: "2rem 0", background: "var(--gray-50)", minHeight: "100vh" }}>
        <div className="container" style={{ maxWidth: "900px" }}>
          <div className="card" style={{ marginBottom: "2rem" }}>
            <h1>Post a New Job</h1>
            <p style={{ color: "#666" }}>Fill in the details to attract the best teachers</p>
          </div>

          {error && (
            <div style={{ background: "#fee2e2", color: "#991b1b", padding: "1rem", borderRadius: "6px", marginBottom: "1.5rem", fontWeight: "500" }}>
              ⚠️ {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="card">
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "1.5rem", marginBottom: "2rem" }}>
              <div>
                <label style={{ display: "block", marginBottom: "0.5rem", fontWeight: "600" }}>Job Title *</label>
                <input
                  type="text"
                  value={formData.title}
                  onChange={(e) => handleChange("title", e.target.value)}
                  placeholder="e.g., Mathematics Teacher"
                  className="form-control"
                  required
                />
              </div>

              <div>
                <label style={{ display: "block", marginBottom: "0.5rem", fontWeight: "600" }}>Subject *</label>
                <input
                  type="text"
                  value={formData.subject}
                  onChange={(e) => handleChange("subject", e.target.value)}
                  placeholder="e.g., Mathematics"
                  className="form-control"
                  required
                />
              </div>

              <div>
                <label style={{ display: "block", marginBottom: "0.5rem", fontWeight: "600" }}>City *</label>
                <input
                  type="text"
                  value={formData.city}
                  onChange={(e) => handleChange("city", e.target.value)}
                  placeholder="e.g., New York"
                  className="form-control"
                  required
                />
              </div>

              <div>
                <label style={{ display: "block", marginBottom: "0.5rem", fontWeight: "600" }}>State *</label>
                <input
                  type="text"
                  value={formData.state}
                  onChange={(e) => handleChange("state", e.target.value)}
                  placeholder="e.g., NY"
                  className="form-control"
                  required
                />
              </div>

              <div>
                <label style={{ display: "block", marginBottom: "0.5rem", fontWeight: "600" }}>Pin Code</label>
                <input
                  type="text"
                  value={formData.pinCode}
                  onChange={(e) => handlePinCodeChange(e.target.value)}
                  placeholder="e.g., 123456"
                  className="form-control"
                />
              </div>

              <div style={{ gridColumn: '1 / -1', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                <div>
                  <label style={{ display: 'block', marginBottom: '0.5rem', fontWeight: '600' }}>Latitude *</label>
                  <input
                    type="number"
                    step="any"
                    min="-90"
                    max="90"
                    value={formData.latitude}
                    onChange={(e) => handleChange('latitude', e.target.value)}
                    placeholder="e.g., 12.9716"
                    className="form-control"
                    required
                  />
                </div>
                <div>
                  <label style={{ display: 'block', marginBottom: '0.5rem', fontWeight: '600' }}>Longitude *</label>
                  <input
                    type="number"
                    step="any"
                    min="-180"
                    max="180"
                    value={formData.longitude}
                    onChange={(e) => handleChange('longitude', e.target.value)}
                    placeholder="e.g., 77.5946"
                    className="form-control"
                    required
                  />
                </div>
              </div>
              <div style={{ gridColumn: '1 / -1' }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    if (!navigator.geolocation) {
                      setError("Geolocation is not supported by your browser. Please click on the map or enter coordinates manually.")
                      return
                    }
                    navigator.geolocation.getCurrentPosition(
                      (pos) => {
                        handleChange('latitude', pos.coords.latitude.toFixed(6))
                        handleChange('longitude', pos.coords.longitude.toFixed(6))
                      },
                      () => setError("Could not detect current location. Please click on the map or enter coordinates manually."),
                      { enableHighAccuracy: false, timeout: 5000 }
                    )
                  }}
                >
                  <MapPin size={16} /> Use My Current Location
                </button>
              </div>

              <div style={{ gridColumn: '1 / -1', marginBottom: '2rem' }}>
                <label style={{ display: 'block', marginBottom: '0.5rem', fontWeight: '600' }}>Select Location on Map</label>
                <p style={{ fontSize: '0.9rem', color: '#666', marginBottom: '1rem' }}>
                  Click on the map to set the job location coordinates
                </p>
                <KarnatakaMap
                  center={[14.0, 76.25]}
                  zoom={7}
                  height="300px"
                  onMapClick={(latlng) => {
                    handleChange('latitude', latlng.lat.toFixed(6))
                    handleChange('longitude', latlng.lng.toFixed(6))
                  }}
                  markers={formData.latitude && formData.longitude ? [{
                    lat: parseFloat(formData.latitude),
                    lng: parseFloat(formData.longitude),
                    popup: 'Selected Location'
                  }] : []}
                />
              </div>

              <div>
                <label style={{ display: "block", marginBottom: "0.5rem", fontWeight: "600" }}>Salary Range</label>
                <input
                  type="text"
                  value={formData.salaryRange}
                  onChange={(e) => handleChange("salaryRange", e.target.value)}
                  placeholder="e.g., ₹5L - 7L"
                  className="form-control"
                />
              </div>

              <div>
                <label style={{ display: "block", marginBottom: "0.5rem", fontWeight: "600" }}>Experience Required</label>
                <input
                  type="text"
                  value={formData.experienceRequired}
                  onChange={(e) => handleChange("experienceRequired", e.target.value)}
                  placeholder="e.g., 2-5 years"
                  className="form-control"
                />
              </div>

              <div>
                <label style={{ display: "block", marginBottom: "0.5rem", fontWeight: "600" }}>Job Type</label>
                <select
                  value={formData.jobType}
                  onChange={(e) => handleChange("jobType", e.target.value)}
                  className="form-control"
                >
                  <option value="full-time">Full-time</option>
                  <option value="part-time">Part-time</option>
                  <option value="contract">Contract</option>
                  <option value="temporary">Temporary</option>
                  <option value="teaching">Teaching</option>
                </select>
              </div>

              <div>
                <label style={{ display: "block", marginBottom: "0.5rem", fontWeight: "600" }}>Location</label>
                <input
                  type="text"
                  value={formData.location}
                  onChange={(e) => handleChange("location", e.target.value)}
                  placeholder="e.g., New York, NY"
                  className="form-control"
                />
              </div>

              <div>
                <label style={{ display: "block", marginBottom: "0.5rem", fontWeight: "600" }}>Employment Type</label>
                <select
                  value={formData.employmentType}
                  onChange={(e) => handleChange("employmentType", e.target.value)}
                  className="form-control"
                >
                  <option value="full-time">Full-time</option>
                  <option value="part-time">Part-time</option>
                  <option value="contract">Contract</option>
                  <option value="temporary">Temporary</option>
                  <option value="internship">Internship</option>
                  <option value="freelance">Freelance</option>
                  <option value="remote">Remote</option>
                </select>
              </div>

              <div>
                <label style={{ display: "block", marginBottom: "0.5rem", fontWeight: "600" }}>Job Status</label>
                <div
                  role="group"
                  aria-label="Job active status bar"
                  style={{
                    display: "flex",
                    background: "#e2e8f0",
                    borderRadius: "9999px",
                    padding: "4px",
                    gap: "4px",
                  }}
                >
                  <button
                    type="button"
                    onClick={() => handleChange("status", "active")}
                    style={{
                      flex: 1,
                      padding: "0.45rem 0.75rem",
                      borderRadius: "9999px",
                      border: "none",
                      fontWeight: "600",
                      fontSize: "0.85rem",
                      cursor: "pointer",
                      background: formData.status !== "inactive" ? "#16a34a" : "transparent",
                      color: formData.status !== "inactive" ? "white" : "#475569",
                    }}
                  >
                    ✓ Active
                  </button>
                  <button
                    type="button"
                    onClick={() => handleChange("status", "inactive")}
                    style={{
                      flex: 1,
                      padding: "0.45rem 0.75rem",
                      borderRadius: "9999px",
                      border: "none",
                      fontWeight: "600",
                      fontSize: "0.85rem",
                      cursor: "pointer",
                      background: formData.status === "inactive" ? "#dc2626" : "transparent",
                      color: formData.status === "inactive" ? "white" : "#475569",
                    }}
                  >
                    ⏸ Not Active
                  </button>
                </div>
              </div>

              <div>
                <label style={{ display: "block", marginBottom: "0.5rem", fontWeight: "600" }}>Start Date</label>
                <input
                  type="date"
                  value={formData.startDate}
                  onChange={(e) => handleChange("startDate", e.target.value)}
                  className="form-control"
                />
              </div>

              <div>
                <label style={{ display: "block", marginBottom: "0.5rem", fontWeight: "600" }}>Application Deadline</label>
                <input
                  type="date"
                  value={formData.deadline}
                  onChange={(e) => handleChange("deadline", e.target.value)}
                  className="form-control"
                />
              </div>

              <div>
                <label style={{ display: "block", marginBottom: "0.5rem", fontWeight: "600" }}>Institution Rating</label>
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  max="5"
                  value={formData.institutionRating}
                  onChange={(e) => handleChange("institutionRating", e.target.value)}
                  placeholder="e.g., 4.5"
                  className="form-control"
                />
              </div>

              <div>
                <label style={{ display: "block", marginBottom: "0.5rem", fontWeight: "600" }}>Employee Count</label>
                <input
                  type="number"
                  min="0"
                  value={formData.employeeCount}
                  onChange={(e) => handleChange("employeeCount", e.target.value)}
                  placeholder="e.g., 50"
                  className="form-control"
                />
              </div>
            </div>

            <div style={{ marginBottom: "2rem" }}>
              <label style={{ display: "block", marginBottom: "0.5rem", fontWeight: "600" }}>Job Description *</label>
              <textarea
                value={formData.description}
                onChange={(e) => handleChange("description", e.target.value)}
                className="form-control"
                rows="5"
                placeholder="Describe the job role and responsibilities..."
                required
              />
            </div>

            <div style={{ marginBottom: "2rem" }}>
              <label style={{ display: "block", marginBottom: "0.5rem", fontWeight: "600" }}>Responsibilities</label>
              <textarea
                value={formData.responsibilities}
                onChange={(e) => handleChange("responsibilities", e.target.value)}
                className="form-control"
                rows="4"
                placeholder="Enter job responsibilities..."
              />
            </div>

            <div style={{ marginBottom: "2rem" }}>
              <label style={{ display: "block", marginBottom: "0.5rem", fontWeight: "600" }}>Requirements</label>
              <textarea
                value={formData.requirements}
                onChange={(e) => handleChange("requirements", e.target.value)}
                className="form-control"
                rows="4"
                placeholder="Enter job requirements..."
              />
            </div>

            <div style={{ marginBottom: "2rem" }}>
              <label style={{ display: "block", marginBottom: "0.5rem", fontWeight: "600" }}>Benefits & Perks</label>
              <textarea
                value={formData.benefits}
                onChange={(e) => handleChange("benefits", e.target.value)}
                className="form-control"
                rows="4"
                placeholder="Enter benefits and perks..."
              />
            </div>

            <div style={{ marginBottom: "2rem" }}>
              <label style={{ display: "block", marginBottom: "0.5rem", fontWeight: "600" }}>Qualifications *</label>
              <textarea
                value={formData.qualifications}
                onChange={(e) => handleChange("qualifications", e.target.value)}
                className="form-control"
                rows="4"
                placeholder="Enter qualifications and requirements..."
                required
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="btn btn-primary"
              style={{ width: "100%", padding: "1rem", fontSize: "1rem" }}
            >
              {loading ? "Posting..." : "Post Job"}
            </button>
          </form>
        </div>
      </section>
    </div>
  )
}
