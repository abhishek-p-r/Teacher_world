"use client"

import { Link, useNavigate } from "react-router-dom"
import { useState } from "react"
import { Eye, EyeOff } from "lucide-react"
import Logo from "../components/Logo"
import { API_URL } from "../config/api"

const getPasswordStrength = (pwd) => {
  if (!pwd) return { score: 0, label: "", color: "#cbd5e1", percent: 0, checks: { length: false, letters: false, numbers: false, symbols: false } }
  const hasMinLength = pwd.length >= 8
  const hasLetter = /[a-zA-Z]/.test(pwd)
  const hasNumber = /[0-9]/.test(pwd)
  const hasSymbol = /[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?~`]/.test(pwd)
  const hasUpperLower = /[a-z]/.test(pwd) && /[A-Z]/.test(pwd)
  const isLong = pwd.length >= 10
  const checks = { length: hasMinLength, letters: hasLetter, numbers: hasNumber, symbols: hasSymbol }
  const allMandatory = hasMinLength && hasLetter && hasNumber && hasSymbol
  if (allMandatory && (hasUpperLower || isLong)) {
    return { score: 3, label: "Strong", color: "#10b981", percent: 100, checks }
  } else if (allMandatory) {
    return { score: 2, label: "Medium", color: "#f59e0b", percent: 66, checks }
  } else {
    return { score: 1, label: "Weak", color: "#ef4444", percent: 33, checks }
  }
}

export default function ForgotPassword() {
  const [email, setEmail] = useState("")
  const [otp, setOtp] = useState("")
  const [newPassword, setNewPassword] = useState("")
  const [confirmPassword, setConfirmPassword] = useState("")
  const [showPassword, setShowPassword] = useState(false)
  const [step, setStep] = useState(1)
  const [loading, setLoading] = useState(false)
  const [message, setMessage] = useState("")
  const [isError, setIsError] = useState(false)
  const [debugOtp, setDebugOtp] = useState("")
  const navigate = useNavigate()

  const handleRequestOtp = async (e) => {
    if (e) e.preventDefault()
    setLoading(true)
    setMessage("")
    setIsError(false)
    try {
      const normalizedEmail = email.trim().toLowerCase()
      const response = await fetch(`${API_URL}/auth/forgot-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: normalizedEmail }),
      })
      const data = await response.json().catch(() => ({}))
      if (response.ok) {
        setDebugOtp(data.debugOtp || "")
        setMessage(data.message || "OTP sent to your email")
        setIsError(false)
        setStep(2)
      } else {
        setMessage(data.message || "Failed to send OTP")
        setIsError(true)
      }
    } catch (error) {
      setMessage("Error requesting OTP")
      setIsError(true)
    }
    setLoading(false)
  }

  const handleResetPassword = async (e) => {
    e.preventDefault()
    setMessage("")
    setIsError(false)
    if (otp.trim().length !== 6) {
      setMessage("Please enter a valid 6-digit OTP.")
      setIsError(true)
      return
    }
    const str = getPasswordStrength(newPassword)
    if (!str.checks.length || !str.checks.letters || !str.checks.numbers || !str.checks.symbols) {
      setMessage("Password must be at least 8 characters long and contain letters, numbers, and special symbols (!@#$...).")
      setIsError(true)
      return
    }
    if (newPassword !== confirmPassword) {
      setMessage("Passwords do not match.")
      setIsError(true)
      return
    }
    setLoading(true)
    try {
      const response = await fetch(`${API_URL}/auth/reset-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: email.trim().toLowerCase(),
          otp: otp.trim(),
          newPassword,
        }),
      })
      const data = await response.json().catch(() => ({}))
      if (response.ok) {
        setMessage(data.message || "Password reset successful!")
        setIsError(false)
        const targetLogin = data.role === "institution" ? "/login-institution" : "/login-teacher"
        setTimeout(() => navigate(targetLogin), 1800)
      } else {
        setMessage(data.message || "Invalid OTP or error resetting password")
        setIsError(true)
      }
    } catch (error) {
      setMessage("Error resetting password")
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
          <h2 style={{ textAlign: "center", marginBottom: "2rem" }}>Reset Password</h2>

          {step === 1 ? (
            <form onSubmit={handleRequestOtp}>
              <div style={{ marginBottom: "1rem" }}>
                <label style={{ display: "block", marginBottom: "0.5rem", fontWeight: "500" }}>Email Address</label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  style={{
                    width: "100%",
                    padding: "0.75rem",
                    border: "1px solid #d1d5db",
                    borderRadius: "0.375rem",
                    fontSize: "1rem",
                  }}
                />
              </div>
              <button type="submit" className="btn btn-primary" style={{ width: "100%" }} disabled={loading}>
                {loading ? "Sending OTP..." : "Send OTP"}
              </button>
            </form>
          ) : (
            <form onSubmit={handleResetPassword}>
              <div style={{ marginBottom: "1rem" }}>
                <label style={{ display: "block", marginBottom: "0.5rem", fontWeight: "500" }}>OTP</label>
                <input
                  type="text"
                  maxLength={6}
                  value={otp}
                  onChange={(e) => setOtp(e.target.value.slice(0, 6).replace(/[^0-9]/g, ""))}
                  required
                  placeholder="Enter 6-digit OTP"
                  style={{
                    width: "100%",
                    padding: "0.75rem",
                    border: "1px solid #d1d5db",
                    borderRadius: "0.375rem",
                    fontSize: "1rem",
                  }}
                />
                {debugOtp && (
                  <div style={{ marginTop: "8px", padding: "8px", background: "#f0fdf4", border: "1px dashed #22c55e", borderRadius: "6px", textAlign: "center", fontSize: "12px", color: "#166534" }}>
                    Reset code: <strong>{debugOtp}</strong>
                    <button
                      type="button"
                      onClick={() => setOtp(debugOtp)}
                      style={{ marginLeft: "8px", background: "none", border: "none", color: "#15803d", fontWeight: "700", cursor: "pointer", textDecoration: "underline" }}
                    >
                      Auto-fill
                    </button>
                  </div>
                )}
              </div>
              <div style={{ marginBottom: "1rem" }}>
                <label style={{ display: "block", marginBottom: "0.5rem", fontWeight: "500" }}>New Password</label>
                <div style={{ position: "relative" }}>
                  <input
                    type={showPassword ? "text" : "password"}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    required
                    placeholder="Min 8 chars with letters, numbers & symbols"
                    style={{
                      width: "100%",
                      padding: "0.75rem",
                      paddingRight: "2.5rem",
                      border: "1px solid #d1d5db",
                      borderRadius: "0.375rem",
                      fontSize: "1rem",
                      boxSizing: "border-box",
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    style={{
                      position: "absolute",
                      right: "0.75rem",
                      top: "50%",
                      transform: "translateY(-50%)",
                      background: "none",
                      border: "none",
                      cursor: "pointer",
                      color: "#64748b",
                    }}
                  >
                    {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
                {newPassword && (() => {
                  const str = getPasswordStrength(newPassword)
                  return (
                    <div style={{ marginTop: "8px" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "4px" }}>
                        <span style={{ fontSize: "12px", color: "#64748b" }}>Password Strength:</span>
                        <span style={{ fontSize: "12px", fontWeight: "700", color: str.color }}>
                          {str.label} Password
                        </span>
                      </div>
                      <div style={{ width: "100%", height: "6px", background: "#e2e8f0", borderRadius: "3px", overflow: "hidden" }}>
                        <div style={{ width: `${str.percent}%`, height: "100%", background: str.color, transition: "width 0.3s, background 0.3s" }} />
                      </div>
                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "4px", marginTop: "8px" }}>
                        <span style={{ fontSize: "11px", color: str.checks.length ? "#10b981" : "#94a3b8" }}>
                          {str.checks.length ? "✓" : "✗"} 8+ Characters
                        </span>
                        <span style={{ fontSize: "11px", color: str.checks.letters ? "#10b981" : "#94a3b8" }}>
                          {str.checks.letters ? "✓" : "✗"} Letters (a-z, A-Z)
                        </span>
                        <span style={{ fontSize: "11px", color: str.checks.numbers ? "#10b981" : "#94a3b8" }}>
                          {str.checks.numbers ? "✓" : "✗"} Numbers (0-9)
                        </span>
                        <span style={{ fontSize: "11px", color: str.checks.symbols ? "#10b981" : "#94a3b8" }}>
                          {str.checks.symbols ? "✓" : "✗"} Special Symbol (!@#$)
                        </span>
                      </div>
                    </div>
                  )
                })()}
              </div>
              <div style={{ marginBottom: "1rem" }}>
                <label style={{ display: "block", marginBottom: "0.5rem", fontWeight: "500" }}>Confirm New Password</label>
                <input
                  type={showPassword ? "text" : "password"}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  required
                  placeholder="Re-enter new password"
                  style={{
                    width: "100%",
                    padding: "0.75rem",
                    border: "1px solid #d1d5db",
                    borderRadius: "0.375rem",
                    fontSize: "1rem",
                    boxSizing: "border-box",
                  }}
                />
                {confirmPassword && (
                  <p style={{ margin: "4px 0 0", fontSize: "12px", color: newPassword === confirmPassword ? "#10b981" : "#ef4444" }}>
                    {newPassword === confirmPassword ? "✓ Passwords match" : "✗ Passwords do not match"}
                  </p>
                )}
              </div>
              <button type="submit" className="btn btn-primary" style={{ width: "100%" }} disabled={loading}>
                {loading ? "Resetting..." : "Reset Password"}
              </button>
              <div style={{ display: "flex", gap: "0.5rem", marginTop: "0.5rem" }}>
                <button
                  type="button"
                  onClick={() => handleRequestOtp()}
                  className="btn btn-secondary"
                  style={{ flex: 1 }}
                  disabled={loading}
                >
                  Resend OTP
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setStep(1)
                    setOtp("")
                    setMessage("")
                    setDebugOtp("")
                  }}
                  className="btn btn-secondary"
                  style={{ flex: 1 }}
                  disabled={loading}
                >
                  Change Email
                </button>
              </div>
            </form>
          )}

          {message && (
            <p
              style={{
                marginTop: "1rem",
                textAlign: "center",
                color: isError ? "#ef4444" : "#10b981",
              }}
            >
              {message}
            </p>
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
