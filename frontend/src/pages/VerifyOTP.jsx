"use client"

import { useState } from "react"
import { useNavigate, useLocation, Link } from "react-router-dom"
import axios from "axios"
import { API_URL } from "../config/api"

export default function VerifyOTP() {
  const navigate = useNavigate()
  const location = useLocation()
  const searchParams = new URLSearchParams(location.search)
  const initialEmail =
    location.state?.email ||
    searchParams.get("email") ||
    sessionStorage.getItem("tempEmail") ||
    ""

  const [email, setEmail] = useState(initialEmail)
  const [otp, setOtp] = useState("")
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")
  const [successMessage, setSuccessMessage] = useState("")
  const [receivedOtp, setReceivedOtp] = useState("")

  const handleSubmit = async (e) => {
    e.preventDefault()
    setError("")
    setSuccessMessage("")

    const normalizedEmail = email.trim().toLowerCase()
    if (!normalizedEmail) {
      setError("Please enter your registered email address.")
      return
    }
    if (otp.trim().length !== 6) {
      setError("Please enter a valid 6-digit OTP.")
      return
    }

    setLoading(true)

    try {
      let tempData = null
      try {
        const rawTemp = sessionStorage.getItem("tempData")
        tempData = rawTemp ? JSON.parse(rawTemp) : null
      } catch (_) {
        tempData = null
      }

      const response = await axios.post(`${API_URL}/auth/verify-otp`, {
        email: normalizedEmail,
        otp: otp.trim(),
        tempData,
      })

      // Store tokens
      localStorage.setItem("accessToken", response.data.accessToken)
      localStorage.setItem("refreshToken", response.data.refreshToken)
      localStorage.setItem("user", JSON.stringify(response.data.user))

      // Clear temp data
      sessionStorage.removeItem("tempEmail")
      sessionStorage.removeItem("tempData")

      // Redirect
      navigate(response.data.user.role === "teacher" ? "/dashboard/teacher" : "/dashboard/institution")
    } catch (err) {
      setError(err.response?.data?.message || "OTP verification failed")
    } finally {
      setLoading(false)
    }
  }

  const handleResend = async () => {
    setError("")
    setSuccessMessage("")
    const normalizedEmail = email.trim().toLowerCase()
    if (!normalizedEmail) {
      setError("Please enter your registered email address first.")
      return
    }
    try {
      sessionStorage.setItem("tempEmail", normalizedEmail)
    } catch (_) {}
    setLoading(true)
    try {
      const response = await axios.post(`${API_URL}/auth/resend-otp`, { email: normalizedEmail })
      setReceivedOtp(response.data?.debugOtp || "")
      setSuccessMessage(response.data?.message || "A fresh 6-digit OTP has been sent to your email.")
    } catch (err) {
      setError(err.response?.data?.message || "Failed to resend OTP")
    } finally {
      setLoading(false)
    }
  }

  return (
    <div style={{ minHeight: "100vh", background: "#f9fafb", display: "flex", alignItems: "center" }}>
      <div className="container">
        <div style={{ maxWidth: "420px", margin: "0 auto" }}>
          <div className="card">
            <h2 style={{ marginBottom: "1rem", textAlign: "center" }}>Verify Email</h2>
            <p style={{ textAlign: "center", marginBottom: "1.5rem", color: "#666" }}>
              Enter your email and the 6-digit OTP sent to your inbox
            </p>

            {error && <div className="alert alert-error">{error}</div>}
            {successMessage && <div className="alert alert-success">{successMessage}</div>}

            <form onSubmit={handleSubmit}>
              <div className="form-group">
                <label>Email Address</label>
                <input
                  type="email"
                  className="form-control"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  placeholder="your.email@example.com"
                />
              </div>

              <div className="form-group">
                <label>6-Digit OTP</label>
                <input
                  type="text"
                  className="form-control"
                  value={otp}
                  onChange={(e) => setOtp(e.target.value.slice(0, 6).replace(/[^0-9]/g, ""))}
                  required
                  placeholder="000000"
                  maxLength="6"
                  style={{ textAlign: "center", fontSize: "1.5rem", letterSpacing: "0.5rem", fontWeight: "bold" }}
                />
                {receivedOtp && (
                  <div style={{ marginTop: "0.75rem", padding: "0.6rem", background: "#f0fdf4", border: "1px dashed #22c55e", borderRadius: "6px", textAlign: "center" }}>
                    <span style={{ fontSize: "0.85rem", color: "#166534" }}>
                      Verification code: <strong>{receivedOtp}</strong>
                    </span>
                    <button
                      type="button"
                      onClick={() => setOtp(receivedOtp)}
                      style={{ marginLeft: "8px", fontSize: "0.8rem", color: "#15803d", fontWeight: "700", background: "none", border: "none", cursor: "pointer", textDecoration: "underline" }}
                    >
                      Auto-fill
                    </button>
                  </div>
                )}
              </div>

              <button type="submit" className="btn btn-primary" style={{ width: "100%" }} disabled={loading}>
                {loading ? "Verifying..." : "Verify"}
              </button>

              <button
                type="button"
                className="btn btn-secondary"
                style={{ width: "100%", marginTop: "0.75rem" }}
                disabled={loading}
                onClick={handleResend}
              >
                Resend OTP
              </button>
            </form>

            <p style={{ textAlign: "center", marginTop: "1rem", fontSize: "0.9rem" }}>
              <Link to="/" style={{ color: "#1a5490", textDecoration: "none" }}>
                Back to Home
              </Link>
            </p>
          </div>
        </div>
      </div>
    </div>
  )
}
