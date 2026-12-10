"use client"

import { useState, useEffect } from "react"
import { MapPin, Loader } from "lucide-react"
import axios from "axios"
import JobsMapView from "./JobsMapView"

import { API_URL } from "../config/api"
import { loadGoogleMapsApi } from "../lib/googleMapsLoader"

export default function NearbyJobsMapSection({ token }) {
  const [profile, setProfile] = useState(null)
  const [mapLoaded, setMapLoaded] = useState(false)
  const [mapError, setMapError] = useState(null)

  useEffect(() => {
    let active = true
    loadGoogleMapsApi()
      .then(() => {
        if (active) setMapLoaded(true)
      })
      .catch((err) => {
        if (active) setMapError(err?.message || "Failed to load Google Maps.")
      })

    fetchProfile()
    return () => {
      active = false
    }
  }, [token])

  const fetchProfile = async () => {
    try {
      const response = await axios.get(`${API_URL}/profile/teacher`, {
        headers: { Authorization: `Bearer ${token}` },
      })
      setProfile(response.data)
    } catch (error) {
      console.error("Error fetching profile:", error)
      setProfile({ city: null, state: null, country: null })
    }
  }

  if (mapError) {
    return (
      <div className="card" style={{ padding: "2rem", textAlign: "center" }}>
        <div style={{ fontSize: "3rem", marginBottom: "1rem" }}>🗺️</div>
        <h4 style={{ marginBottom: "1rem", color: "#333" }}>Map Unavailable</h4>
        <p style={{ color: "#666", marginBottom: "1rem" }}>{mapError}</p>
        <p style={{ color: "#999", fontSize: "0.875rem" }}>
          Jobs will still be displayed below. You can browse jobs without the map.
        </p>
      </div>
    )
  }

  if (!mapLoaded) {
    return (
      <div className="card" style={{ padding: "2rem", textAlign: "center" }}>
        <Loader size={32} style={{ margin: "0 auto 1rem", color: "#1a5490", animation: "spin 1s linear infinite" }} />
        <p>Loading map...</p>
      </div>
    )
  }

  return (
    <div>
      <div style={{ marginBottom: "1.5rem" }}>
        <h3 style={{ marginBottom: "1rem", color: "#1a5490", display: "flex", alignItems: "center", gap: "0.5rem" }}>
          <MapPin size={24} /> Jobs Near {profile?.city || "You"}
        </h3>
        {profile?.city && (
          <p style={{ color: "#666" }}>
            Showing job opportunities near{" "}
            <strong>
              {profile.city}{profile?.state ? `, ${profile.state}` : ""}
            </strong>
          </p>
        )}
      </div>

      <div className="card" style={{ padding: "1rem", height: "470px", display: "flex", alignItems: "center", justifyContent: "center" }}>
        <JobsMapView city={profile?.city} state={profile?.state} country={profile?.country} token={token} />
      </div>

      <div style={{ marginTop: "1rem", fontSize: "0.875rem", color: "#666", textAlign: "center" }}>
        <p>Click on markers to view job details. Update your location in your profile to see jobs in different areas.</p>
        <p style={{ marginTop: "0.5rem", fontStyle: "italic" }}>
          💡 Jobs are also listed below the map for easy browsing
        </p>
      </div>
    </div>
  )
}
