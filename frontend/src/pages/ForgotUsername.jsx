"use client"

import { Link, useNavigate } from "react-router-dom"
import { useState } from "react"
import Logo from "../components/Logo"
import { API_URL } from "../config/api"

export default function ForgotUsername() {
  const [email, setEmail] = useState("")
  const [loading, setLoading] = useState(false)
  const [message, setMessage] = useState("")
  const [isError, setIsError] = useState(false)
  const [accountInfo, setAccountInfo] = useState(null)
  const navigate = useNavigate()

  const handleSubmit = async (e) => {
    e.preventDefault()
    setLoading(true)
    setMessage("")
    setIsError(false)
    setAccountInfo(null)
    try {
      const normalizedEmail = email.trim().toLowerCase()
      const response = await fetch(`${API_URL}/auth/forgot-username`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: normalizedEmail }),
      })
      const data = await response.json().catch(() => ({}))
      if (response.ok) {
        setAccountInfo({
          username: data.username || normalizedEmail,
          name: data.name || "",
          role: data.role || "",
        })
        setMessage(data.message || "Username found!")
        setIsError(false)
      } else {
        setMessage(data.message || "Email not found in our system")
        setIsError(true)
      }
    } catch (error) {
      setMessage("Error retrieving username")
      setIsError(true)
    }
    setLoading(false)
  }

  return (
    <div style={{ minHeight: "100vh", display: "flex", flexDirection: "column" }}>
      <nav className="navbar">
        <div className="container flex justify-between">
          <Link to="/" className="navbar-brand" style={{ textDecoration: "none" }}>
            <Logo />
          </Link>
        </div>
      </nav>

      <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", padding: "2rem" }}>
        <div className="card" style={{ maxWidth: "400px", width: "100%" }}>
          <h2 style={{ textAlign: "center", marginBottom: "2rem" }}>Recover Username</h2>

          <form onSubmit={handleSubmit}>
            <div style={{ marginBottom: "1rem" }}>
              <label style={{ display: "block", marginBottom: "0.5rem", fontWeight: "500" }}>Email Address</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                placeholder="Enter your registered email"
                style={{
                  width: "100%",
                  padding: "0.75rem",
                  border: "1px solid #d1d5db",
                  borderRadius: "0.375rem",
                  fontSize: "1rem",
                  boxSizing: "border-box",
                }}
              />
            </div>
            <button type="submit" className="btn btn-primary" style={{ width: "100%" }} disabled={loading}>
              {loading ? "Searching..." : "Find Username"}
            </button>
          </form>

          {message && (
            <div
              style={{
                marginTop: "1rem",
                padding: "1rem",
                background: isError ? "#fef2f2" : "#f0fdf4",
                borderRadius: "0.375rem",
                borderLeft: `4px solid ${isError ? "#ef4444" : "#10b981"}`,
              }}
            >
              <p style={{ color: isError ? "#991b1b" : "#065f46", margin: 0 }}>{message}</p>
              {accountInfo?.username && (
                <div style={{ color: "#1f2937", marginTop: "0.5rem", fontSize: "0.9rem" }}>
                  <p style={{ margin: "0.25rem 0", fontWeight: "600" }}>Username / Email: {accountInfo.username}</p>
                  {accountInfo.name && <p style={{ margin: "0.25rem 0" }}>Name: {accountInfo.name}</p>}
                  {accountInfo.role && <p style={{ margin: "0.25rem 0", textTransform: "capitalize" }}>Account Type: {accountInfo.role}</p>}
                </div>
              )}
            </div>
          )}

          <p style={{ textAlign: "center", marginTop: "1rem", fontSize: "0.9rem" }}>
            <Link to="/login-teacher" style={{ color: "#1a5490", textDecoration: "none", marginRight: "1rem" }}>
              Teacher Login
            </Link>
            <Link to="/login-institution" style={{ color: "#1a5490", textDecoration: "none" }}>
              Institution Login
            </Link>
          </p>
        </div>
      </div>
    </div>
  )
}
