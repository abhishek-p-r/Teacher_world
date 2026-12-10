import React, { useEffect, useState, useRef } from "react"
import { useParams, useNavigate, Link } from "react-router-dom"
import { io } from "socket.io-client"
import {
  Video,
  VideoOff,
  Mic,
  MicOff,
  MonitorUp,
  MessageSquare,
  PhoneOff,
  Copy,
  Users,
  ShieldCheck,
  ExternalLink,
  Send,
  CheckCircle,
  AlertCircle,
  ArrowLeft,
} from "lucide-react"
import { API_URL, BASE_URL } from "../config/api"
import { getAuthToken } from "../lib/auth"

const ICE_SERVERS = {
  iceServers: [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
  ],
}

export default function Zoom() {
  const { interviewId } = useParams()
  const navigate = useNavigate()
  const token = getAuthToken() || localStorage.getItem("accessToken")

  let currentUser = null
  try {
    currentUser = JSON.parse(localStorage.getItem("user") || "null")
  } catch {
    currentUser = null
  }

  const [meeting, setMeeting] = useState(null)
  const [interviewsList, setInterviewsList] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  const [inMeeting, setInMeeting] = useState(false)
  const [audioMuted, setAudioMuted] = useState(false)
  const [videoOff, setVideoOff] = useState(false)
  const [screenSharing, setScreenSharing] = useState(false)
  const [mediaNotice, setMediaNotice] = useState("")
  const [showChat, setShowChat] = useState(false)
  const [chatMessages, setChatMessages] = useState([])
  const [chatInput, setChatInput] = useState("")
  const [unreadChat, setUnreadChat] = useState(0)
  const [elapsedSeconds, setElapsedSeconds] = useState(0)
  const [remotePeers, setRemotePeers] = useState({}) // { socketId: { stream, participant, audioMuted, videoOff } }
  const [copied, setCopied] = useState(false)

  const localVideoRef = useRef(null)
  const previewVideoRef = useRef(null)
  const localStreamRef = useRef(null)
  const screenStreamRef = useRef(null)
  const socketRef = useRef(null)
  const peersRef = useRef({}) // { socketId: RTCPeerConnection }
  const showChatRef = useRef(showChat)
  showChatRef.current = showChat

  useEffect(() => {
    if (!token) {
      navigate("/login-teacher")
      return
    }
    if (interviewId) {
      fetchMeetingDetails()
    } else {
      fetchAllInterviewsForSelector()
    }
    return () => {
      cleanupCall()
    }
  }, [interviewId])

  useEffect(() => {
    if (!inMeeting) return
    const timer = setInterval(() => {
      setElapsedSeconds((prev) => prev + 1)
    }, 1000)
    return () => clearInterval(timer)
  }, [inMeeting])

  useEffect(() => {
    if (localVideoRef.current && localStreamRef.current) {
      localVideoRef.current.srcObject = localStreamRef.current
    }
    if (previewVideoRef.current && localStreamRef.current) {
      previewVideoRef.current.srcObject = localStreamRef.current
    }
  }, [inMeeting, videoOff])

  const fetchMeetingDetails = async () => {
    try {
      setLoading(true)
      setError(null)
      const res = await fetch(`${API_URL}/interviews/${interviewId}`, {
        headers: { Authorization: `Bearer ${token}` },
      })
      if (!res.ok) throw new Error("Failed to fetch interview details")
      const interview = await res.json()
      setMeeting(interview)
      await initLocalMediaPreview()
    } catch (err) {
      console.error("Error loading interview:", err)
      setError(err.message || "Failed to load interview details")
    } finally {
      setLoading(false)
    }
  }

  const fetchAllInterviewsForSelector = async () => {
    try {
      setLoading(true)
      setError(null)
      const res = await fetch(`${API_URL}/interviews`, {
        headers: { Authorization: `Bearer ${token}` },
      })
      if (!res.ok) throw new Error("Failed to fetch scheduled interviews")
      const list = await res.json()
      setInterviewsList(Array.isArray(list) ? list : [])
    } catch (err) {
      setError(err.message || "Failed to fetch interviews")
    } finally {
      setLoading(false)
    }
  }

  const initLocalMediaPreview = async () => {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setMediaNotice("Camera/Microphone API unavailable in this browser. You can still join via audio/chat.")
      return null
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true })
      localStreamRef.current = stream
      if (previewVideoRef.current) previewVideoRef.current.srcObject = stream
      if (localVideoRef.current) localVideoRef.current.srcObject = stream
      setMediaNotice("")
      return stream
    } catch (videoErr) {
      try {
        const audioOnly = await navigator.mediaDevices.getUserMedia({ video: false, audio: true })
        localStreamRef.current = audioOnly
        setVideoOff(true)
        setMediaNotice("Camera unavailable or blocked — joined with microphone audio.")
        return audioOnly
      } catch (audioErr) {
        setVideoOff(true)
        setAudioMuted(true)
        setMediaNotice("No camera/microphone detected or permission denied — joined in view & chat mode.")
        return null
      }
    }
  }

  const getParticipantInfo = () => ({
    name:
      currentUser?.name ||
      (currentUser?.role === "institution"
        ? meeting?.institution?.institutionName || "Institution Host"
        : meeting?.teacher?.name || "Teacher Candidate"),
    role: currentUser?.role || "participant",
  })

  const createPeerConnection = (peerSocketId, peerParticipant, isInitiator) => {
    if (peersRef.current[peerSocketId]) {
      return peersRef.current[peerSocketId]
    }
    const pc = new RTCPeerConnection(ICE_SERVERS)
    peersRef.current[peerSocketId] = pc

    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((track) => {
        pc.addTrack(track, localStreamRef.current)
      })
    }

    pc.onicecandidate = (event) => {
      if (event.candidate && socketRef.current) {
        socketRef.current.emit("zoom_ice_candidate", {
          to: peerSocketId,
          candidate: event.candidate,
        })
      }
    }

    pc.ontrack = (event) => {
      const [remoteStream] = event.streams
      setRemotePeers((prev) => ({
        ...prev,
        [peerSocketId]: {
          ...(prev[peerSocketId] || {}),
          participant: peerParticipant || prev[peerSocketId]?.participant || { name: "Participant" },
          stream: remoteStream,
        },
      }))
    }

    pc.onconnectionstatechange = () => {
      if (["failed", "closed", "disconnected"].includes(pc.connectionState)) {
        if (pc.connectionState === "closed") removePeer(peerSocketId)
      }
    }

    if (isInitiator) {
      pc.createOffer({ offerToReceiveAudio: true, offerToReceiveVideo: true })
        .then((offer) => pc.setLocalDescription(offer))
        .then(() => {
          socketRef.current?.emit("zoom_offer", {
            to: peerSocketId,
            offer: pc.localDescription,
            participant: getParticipantInfo(),
          })
        })
        .catch((err) => console.error("WebRTC offer error:", err))
    }

    return pc
  }

  const removePeer = (peerSocketId) => {
    if (peersRef.current[peerSocketId]) {
      try {
        peersRef.current[peerSocketId].close()
      } catch {}
      delete peersRef.current[peerSocketId]
    }
    setRemotePeers((prev) => {
      const next = { ...prev }
      delete next[peerSocketId]
      return next
    })
  }

  const joinMeetingRoom = async () => {
    if (!localStreamRef.current) {
      await initLocalMediaPreview()
    }
    setInMeeting(true)
    setElapsedSeconds(0)

    const socket = io(BASE_URL, {
      transports: ["websocket", "polling"],
      auth: { token },
    })
    socketRef.current = socket
    const participant = getParticipantInfo()

    socket.on("connect", () => {
      socket.emit("zoom_join_room", {
        roomId: interviewId,
        participant,
      })
    })

    socket.on("zoom_existing_peers", ({ peers }) => {
      if (!Array.isArray(peers)) return
      peers.forEach(({ socketId, participant: pInfo }) => {
        setRemotePeers((prev) => ({
          ...prev,
          [socketId]: { ...(prev[socketId] || {}), participant: pInfo },
        }))
        createPeerConnection(socketId, pInfo, true)
      })
    })

    socket.on("zoom_user_joined", ({ socketId, participant: pInfo }) => {
      setRemotePeers((prev) => ({
        ...prev,
        [socketId]: { ...(prev[socketId] || {}), participant: pInfo },
      }))
    })

    socket.on("zoom_offer", async ({ from, offer, participant: pInfo }) => {
      try {
        const pc = createPeerConnection(from, pInfo, false)
        await pc.setRemoteDescription(new RTCSessionDescription(offer))
        const answer = await pc.createAnswer()
        await pc.setLocalDescription(answer)
        socket.emit("zoom_answer", { to: from, answer: pc.localDescription })
      } catch (err) {
        console.error("Failed handling WebRTC offer:", err)
      }
    })

    socket.on("zoom_answer", async ({ from, answer }) => {
      const pc = peersRef.current[from]
      if (!pc) return
      try {
        await pc.setRemoteDescription(new RTCSessionDescription(answer))
      } catch (err) {
        console.error("Failed setting remote answer:", err)
      }
    })

    socket.on("zoom_ice_candidate", async ({ from, candidate }) => {
      const pc = peersRef.current[from]
      if (!pc || !candidate) return
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate))
      } catch (err) {
        console.error("Failed adding ICE candidate:", err)
      }
    })

    socket.on("zoom_media_state", ({ socketId, audioMuted: aMuted, videoOff: vOff, screenSharing: sShare }) => {
      setRemotePeers((prev) => ({
        ...prev,
        [socketId]: {
          ...(prev[socketId] || {}),
          audioMuted: aMuted,
          videoOff: vOff,
          screenSharing: sShare,
        },
      }))
    })

    socket.on("zoom_chat_message", (msg) => {
      setChatMessages((prev) => [...prev, msg])
      if (!showChatRef.current) {
        setUnreadChat((prev) => prev + 1)
      }
    })

    socket.on("zoom_user_left", ({ socketId }) => {
      removePeer(socketId)
    })
  }

  const cleanupCall = () => {
    if (socketRef.current) {
      socketRef.current.emit("zoom_leave_room", { roomId: interviewId })
      socketRef.current.disconnect()
      socketRef.current = null
    }
    Object.keys(peersRef.current).forEach((id) => removePeer(id))
    if (screenStreamRef.current) {
      screenStreamRef.current.getTracks().forEach((t) => t.stop())
      screenStreamRef.current = null
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop())
      localStreamRef.current = null
    }
  }

  const handleLeaveMeeting = () => {
    cleanupCall()
    setInMeeting(false)
    setScreenSharing(false)
    navigate(-1)
  }

  const toggleMute = () => {
    const nextMuted = !audioMuted
    if (localStreamRef.current) {
      localStreamRef.current.getAudioTracks().forEach((t) => {
        t.enabled = !nextMuted
      })
    }
    setAudioMuted(nextMuted)
    socketRef.current?.emit("zoom_media_state", {
      roomId: interviewId,
      audioMuted: nextMuted,
      videoOff,
      screenSharing,
    })
  }

  const toggleVideo = () => {
    const nextVideoOff = !videoOff
    if (localStreamRef.current) {
      localStreamRef.current.getVideoTracks().forEach((t) => {
        t.enabled = !nextVideoOff
      })
    }
    setVideoOff(nextVideoOff)
    socketRef.current?.emit("zoom_media_state", {
      roomId: interviewId,
      audioMuted,
      videoOff: nextVideoOff,
      screenSharing,
    })
  }

  const toggleScreenShare = async () => {
    if (screenSharing) {
      if (screenStreamRef.current) {
        screenStreamRef.current.getTracks().forEach((t) => t.stop())
        screenStreamRef.current = null
      }
      const cameraTrack = localStreamRef.current?.getVideoTracks()?.[0]
      if (cameraTrack) {
        Object.values(peersRef.current).forEach((pc) => {
          const sender = pc.getSenders().find((s) => s.track && s.track.kind === "video")
          if (sender) sender.replaceTrack(cameraTrack)
        })
        if (localVideoRef.current) localVideoRef.current.srcObject = localStreamRef.current
      }
      setScreenSharing(false)
      socketRef.current?.emit("zoom_media_state", {
        roomId: interviewId,
        audioMuted,
        videoOff,
        screenSharing: false,
      })
      return
    }

    if (!navigator.mediaDevices?.getDisplayMedia) {
      alert("Screen sharing is not supported in this browser.")
      return
    }
    try {
      const displayStream = await navigator.mediaDevices.getDisplayMedia({ video: true })
      const screenTrack = displayStream.getVideoTracks()[0]
      screenStreamRef.current = displayStream
      Object.values(peersRef.current).forEach((pc) => {
        const sender = pc.getSenders().find((s) => s.track && s.track.kind === "video")
        if (sender) sender.replaceTrack(screenTrack)
      })
      if (localVideoRef.current) localVideoRef.current.srcObject = displayStream
      setScreenSharing(true)
      socketRef.current?.emit("zoom_media_state", {
        roomId: interviewId,
        audioMuted,
        videoOff: false,
        screenSharing: true,
      })
      screenTrack.onended = () => {
        setScreenSharing(false)
        const camTrack = localStreamRef.current?.getVideoTracks()?.[0]
        if (camTrack) {
          Object.values(peersRef.current).forEach((pc) => {
            const sender = pc.getSenders().find((s) => s.track && s.track.kind === "video")
            if (sender) sender.replaceTrack(camTrack)
          })
          if (localVideoRef.current) localVideoRef.current.srcObject = localStreamRef.current
        }
      }
    } catch (err) {
      console.error("Screen share cancelled/failed:", err)
    }
  }

  const sendChatMessage = (e) => {
    e.preventDefault()
    if (!chatInput.trim() || !socketRef.current) return
    const p = getParticipantInfo()
    socketRef.current.emit("zoom_chat_message", {
      roomId: interviewId,
      senderName: p.name,
      senderRole: p.role,
      text: chatInput.trim(),
    })
    setChatInput("")
  }

  const copyMeetingLink = () => {
    const shareUrl = `${window.location.origin}/zoom/${interviewId}`
    navigator.clipboard?.writeText(shareUrl)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  const handleMarkCompleted = async () => {
    if (!confirm("Mark this interview as Completed and end meeting?")) return
    try {
      await fetch(`${API_URL}/interviews/${interviewId}/status`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ status: "completed" }),
      })
      handleLeaveMeeting()
    } catch (err) {
      console.error("Failed to mark interview completed:", err)
      alert("Failed to update interview status")
    }
  }

  const formatDuration = (secs) => {
    const m = String(Math.floor(secs / 60)).padStart(2, "0")
    const s = String(secs % 60).padStart(2, "0")
    return `${m}:${s}`
  }

  if (loading) {
    return (
      <div style={{ minHeight: "100vh", background: "#0f172a", color: "white", display: "flex", alignItems: "center", justifyContent: "center" }}>
        <div style={{ textAlign: "center" }}>
          <Video size={40} style={{ color: "#3b82f6", margin: "0 auto 1rem" }} />
          <p>Preparing Zoom Interview Room...</p>
        </div>
      </div>
    )
  }

  if (!interviewId) {
    return (
      <div style={{ minHeight: "100vh", background: "#f8fafc", padding: "2rem" }}>
        <div style={{ maxWidth: "850px", margin: "0 auto" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1.5rem" }}>
            <h1 style={{ color: "#1a5490", margin: 0 }}>🎥 Zoom Interview Rooms</h1>
            <button onClick={() => navigate(-1)} className="btn btn-secondary btn-sm">
              <ArrowLeft size={16} /> Back
            </button>
          </div>
          {error && <div style={{ color: "#dc2626", marginBottom: "1rem" }}>{error}</div>}
          {interviewsList.length === 0 ? (
            <div className="card text-center" style={{ padding: "3rem" }}>
              <p>No scheduled interviews found yet.</p>
            </div>
          ) : (
            <div style={{ display: "grid", gap: "1rem" }}>
              {interviewsList.map((iv) => (
                <div key={iv._id} className="card" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "1rem" }}>
                  <div>
                    <h3 style={{ margin: "0 0 0.25rem" }}>
                      {iv.position || "Interview"} — {iv.institution?.institutionName || iv.teacher?.name || "Session"}
                    </h3>
                    <p style={{ margin: 0, color: "#64748b", fontSize: "0.875rem" }}>
                      {new Date(iv.scheduledDate).toLocaleString()} • Status: {iv.status}
                    </p>
                  </div>
                  <Link to={`/zoom/${iv._id}`} className="btn btn-primary btn-sm">
                    <Video size={16} /> Join Meeting
                  </Link>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    )
  }

  if (error || !meeting) {
    return (
      <div style={{ minHeight: "100vh", background: "#0f172a", color: "white", display: "flex", alignItems: "center", justifyContent: "center", padding: "1.5rem" }}>
        <div style={{ background: "#1e293b", borderRadius: "12px", padding: "2rem", maxWidth: "480px", textAlign: "center" }}>
          <AlertCircle size={40} style={{ color: "#f87171", margin: "0 auto 1rem" }} />
          <h2 style={{ marginBottom: "0.5rem" }}>Unable to Open Meeting</h2>
          <p style={{ color: "#cbd5e1", marginBottom: "1.5rem" }}>{error || "Interview details could not be loaded."}</p>
          <button onClick={() => navigate(-1)} className="btn btn-primary">
            Go Back
          </button>
        </div>
      </div>
    )
  }

  const externalZoomUrl =
    typeof meeting.zoomJoinUrl === "string" && /^https?:\/\//i.test(meeting.zoomJoinUrl)
      ? meeting.zoomJoinUrl
      : null
  const remoteEntries = Object.entries(remotePeers)

  // Pre-Join Zoom Waiting Lobby
  if (!inMeeting) {
    return (
      <div style={{ minHeight: "100vh", background: "#0f172a", color: "white", padding: "2rem 1rem", display: "flex", alignItems: "center", justifyContent: "center" }}>
        <div style={{ width: "100%", maxWidth: "960px", background: "#1e293b", borderRadius: "16px", padding: "2rem", boxShadow: "0 20px 50px rgba(0,0,0,0.4)" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "1rem", marginBottom: "1.5rem" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
              <div style={{ background: "#2563eb", padding: "0.6rem", borderRadius: "10px", display: "flex" }}>
                <Video size={24} />
              </div>
              <div>
                <h1 style={{ fontSize: "1.4rem", margin: 0 }}>
                  Interview: {meeting.position || "Teacher Interview"}
                </h1>
                <p style={{ margin: 0, color: "#94a3b8", fontSize: "0.875rem" }}>
                  {meeting.institution?.institutionName || "Institution"} ↔ {meeting.teacher?.name || "Candidate"}
                </p>
              </div>
            </div>
            <button
              onClick={() => {
                cleanupCall()
                navigate(-1)
              }}
              style={{ background: "#334155", color: "white", border: "none", padding: "0.5rem 1rem", borderRadius: "8px", cursor: "pointer" }}
            >
              ← Back
            </button>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: "1.5rem", alignItems: "center" }}>
            {/* Camera Preview */}
            <div style={{ position: "relative", background: "#020617", borderRadius: "12px", overflow: "hidden", aspectRatio: "16/9", display: "flex", alignItems: "center", justifyContent: "center", border: "1px solid #334155" }}>
              {!videoOff && localStreamRef.current ? (
                <video
                  ref={previewVideoRef}
                  autoPlay
                  muted
                  playsInline
                  style={{ width: "100%", height: "100%", objectFit: "cover", transform: "scaleX(-1)" }}
                />
              ) : (
                <div style={{ textAlign: "center", color: "#94a3b8" }}>
                  <VideoOff size={40} style={{ margin: "0 auto 0.5rem" }} />
                  <p style={{ margin: 0, fontSize: "0.875rem" }}>Camera is Off</p>
                </div>
              )}
              <div style={{ position: "absolute", bottom: "12px", left: "50%", transform: "translateX(-50%)", display: "flex", gap: "0.75rem" }}>
                <button
                  type="button"
                  onClick={toggleMute}
                  style={{
                    background: audioMuted ? "#dc2626" : "rgba(15,23,42,0.8)",
                    color: "white",
                    border: "1px solid #475569",
                    borderRadius: "9999px",
                    padding: "0.6rem",
                    cursor: "pointer",
                  }}
                  title={audioMuted ? "Unmute Mic" : "Mute Mic"}
                >
                  {audioMuted ? <MicOff size={18} /> : <Mic size={18} />}
                </button>
                <button
                  type="button"
                  onClick={toggleVideo}
                  style={{
                    background: videoOff ? "#dc2626" : "rgba(15,23,42,0.8)",
                    color: "white",
                    border: "1px solid #475569",
                    borderRadius: "9999px",
                    padding: "0.6rem",
                    cursor: "pointer",
                  }}
                  title={videoOff ? "Start Video" : "Stop Video"}
                >
                  {videoOff ? <VideoOff size={18} /> : <Video size={18} />}
                </button>
              </div>
            </div>

            {/* Meeting Details & Join */}
            <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
              {mediaNotice && (
                <div style={{ background: "#422006", border: "1px solid #a16207", color: "#fde68a", padding: "0.75rem", borderRadius: "8px", fontSize: "0.8rem" }}>
                  {mediaNotice}
                </div>
              )}
              <div style={{ background: "#0f172a", borderRadius: "10px", padding: "1rem", border: "1px solid #334155", display: "grid", gap: "0.6rem", fontSize: "0.9rem" }}>
                <div><strong>Scheduled:</strong> {new Date(meeting.scheduledDate).toLocaleString()}</div>
                <div><strong>Status:</strong> <span style={{ textTransform: "capitalize", color: "#4ade80" }}>{meeting.status}</span></div>
                {meeting.interviewerName && <div><strong>Interviewer:</strong> {meeting.interviewerName}</div>}
                <div><strong>Meeting ID:</strong> {meeting.zoomMeetingId || meeting._id}</div>
              </div>

              <button
                type="button"
                onClick={joinMeetingRoom}
                style={{
                  background: "#2563eb",
                  color: "white",
                  border: "none",
                  borderRadius: "10px",
                  padding: "0.9rem 1.25rem",
                  fontSize: "1rem",
                  fontWeight: "600",
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: "0.5rem",
                }}
              >
                <Video size={20} /> Join Zoom Meeting Now
              </button>

              <div style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap" }}>
                <button
                  type="button"
                  onClick={copyMeetingLink}
                  style={{
                    flex: 1,
                    background: "#334155",
                    color: "white",
                    border: "none",
                    borderRadius: "8px",
                    padding: "0.65rem 1rem",
                    fontSize: "0.875rem",
                    cursor: "pointer",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: "0.4rem",
                  }}
                >
                  <Copy size={16} /> {copied ? "Link Copied!" : "Copy Invite Link"}
                </button>
                {externalZoomUrl && (
                  <a
                    href={externalZoomUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{
                      flex: 1,
                      background: "#0ea5e9",
                      color: "white",
                      borderRadius: "8px",
                      padding: "0.65rem 1rem",
                      fontSize: "0.875rem",
                      textDecoration: "none",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: "0.4rem",
                    }}
                  >
                    <ExternalLink size={16} /> External Zoom
                  </a>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    )
  }

  // Active Zoom Meeting Interface
  return (
    <div style={{ height: "100vh", background: "#0b0f19", color: "white", display: "flex", flexDirection: "column", overflow: "hidden" }}>
      {/* Top Zoom Status Bar */}
      <header style={{ padding: "0.75rem 1.25rem", background: "#111827", borderBottom: "1px solid #1f2937", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.75rem" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
          <ShieldCheck size={20} style={{ color: "#22c55e" }} />
          <div>
            <div style={{ fontWeight: "600", fontSize: "0.95rem" }}>
              {meeting.position || "Teacher Interview"} — {meeting.institution?.institutionName || "TeacherWorld"}
            </div>
            <div style={{ fontSize: "0.75rem", color: "#9ca3af" }}>
              Meeting ID: {meeting.zoomMeetingId || meeting._id}
            </div>
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
          <span style={{ background: "#1f2937", padding: "0.3rem 0.7rem", borderRadius: "9999px", fontSize: "0.8rem", display: "flex", alignItems: "center", gap: "0.35rem" }}>
            <Users size={14} /> {remoteEntries.length + 1}
          </span>
          <span style={{ background: "#dc2626", padding: "0.3rem 0.7rem", borderRadius: "9999px", fontSize: "0.8rem", fontWeight: "600" }}>
            ● {formatDuration(elapsedSeconds)}
          </span>
        </div>
      </header>

      {/* Main Stage + Optional Chat Sidebar */}
      <div style={{ flex: 1, display: "flex", overflow: "hidden", position: "relative" }}>
        <div style={{ flex: 1, padding: "1rem", display: "grid", gridTemplateColumns: remoteEntries.length > 0 ? "repeat(auto-fit, minmax(300px, 1fr))" : "1fr", gap: "1rem", alignItems: "center", justifyItems: "center", overflowY: "auto" }}>
          {/* Remote Participant Tiles */}
          {remoteEntries.length === 0 ? (
            <div style={{ width: "100%", maxWidth: "760px", aspectRatio: "16/9", background: "#111827", borderRadius: "14px", border: "1px solid #1f2937", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", textAlign: "center", padding: "2rem" }}>
              <div style={{ width: "72px", height: "72px", borderRadius: "50%", background: "#1e3a8a", display: "flex", alignItems: "center", justifyContent: "center", marginBottom: "1rem" }}>
                <Users size={34} />
              </div>
              <h3 style={{ margin: "0 0 0.5rem" }}>Waiting for the other participant to join...</h3>
              <p style={{ color: "#9ca3af", maxWidth: "420px", fontSize: "0.9rem", marginBottom: "1rem" }}>
                Share the meeting invite link or wait for {currentUser?.role === "institution" ? (meeting.teacher?.name || "the candidate") : (meeting.institution?.institutionName || "the interviewer")} to join from their Dashboard.
              </p>
              <button
                type="button"
                onClick={copyMeetingLink}
                style={{ background: "#2563eb", color: "white", border: "none", borderRadius: "8px", padding: "0.55rem 1rem", cursor: "pointer", display: "inline-flex", alignItems: "center", gap: "0.4rem" }}
              >
                <Copy size={15} /> {copied ? "Invite Link Copied!" : "Copy Invite Link"}
              </button>
            </div>
          ) : (
            remoteEntries.map(([peerId, peer]) => (
              <RemoteVideoTile key={peerId} peer={peer} />
            ))
          )}

          {/* Local Self-View Tile */}
          <div style={{
            width: remoteEntries.length === 0 ? "260px" : "100%",
            position: remoteEntries.length === 0 ? "absolute" : "relative",
            bottom: remoteEntries.length === 0 ? "1.25rem" : "auto",
            right: remoteEntries.length === 0 ? "1.25rem" : "auto",
            aspectRatio: "16/9",
            background: "#1f2937",
            borderRadius: "12px",
            overflow: "hidden",
            border: "2px solid #3b82f6",
            boxShadow: "0 10px 25px rgba(0,0,0,0.5)",
          }}>
            {(!videoOff || screenSharing) && localStreamRef.current ? (
              <video
                ref={localVideoRef}
                autoPlay
                muted
                playsInline
                style={{ width: "100%", height: "100%", objectFit: "cover", transform: screenSharing ? "none" : "scaleX(-1)" }}
              />
            ) : (
              <div style={{ height: "100%", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", color: "#9ca3af" }}>
                <VideoOff size={28} />
                <span style={{ fontSize: "0.8rem", marginTop: "0.4rem" }}>Camera Off</span>
              </div>
            )}
            <div style={{ position: "absolute", bottom: "8px", left: "8px", background: "rgba(0,0,0,0.65)", padding: "2px 8px", borderRadius: "6px", fontSize: "0.75rem", display: "flex", alignItems: "center", gap: "0.35rem" }}>
              {audioMuted && <MicOff size={12} style={{ color: "#f87171" }} />}
              <span>{getParticipantInfo().name} (You){screenSharing ? " • Screen" : ""}</span>
            </div>
          </div>
        </div>

        {/* In-Meeting Chat Panel */}
        {showChat && (
          <aside style={{ width: "320px", maxWidth: "100%", background: "#111827", borderLeft: "1px solid #1f2937", display: "flex", flexDirection: "column" }}>
            <div style={{ padding: "0.85rem 1rem", borderBottom: "1px solid #1f2937", fontWeight: "600", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span>Meeting Chat</span>
              <button onClick={() => setShowChat(false)} style={{ background: "none", border: "none", color: "#9ca3af", cursor: "pointer" }}>✕</button>
            </div>
            <div style={{ flex: 1, padding: "0.85rem", overflowY: "auto", display: "flex", flexDirection: "column", gap: "0.65rem" }}>
              {chatMessages.length === 0 ? (
                <p style={{ color: "#6b7280", fontSize: "0.85rem", textAlign: "center", marginTop: "2rem" }}>
                  No messages yet. Say hello!
                </p>
              ) : (
                chatMessages.map((m) => (
                  <div key={m.id} style={{ background: "#1f2937", padding: "0.6rem 0.75rem", borderRadius: "8px" }}>
                    <div style={{ fontSize: "0.75rem", color: "#60a5fa", fontWeight: "600", marginBottom: "0.2rem" }}>
                      {m.senderName}
                    </div>
                    <div style={{ fontSize: "0.875rem", color: "#f3f4f6" }}>{m.text}</div>
                  </div>
                ))
              )}
            </div>
            <form onSubmit={sendChatMessage} style={{ padding: "0.75rem", borderTop: "1px solid #1f2937", display: "flex", gap: "0.5rem" }}>
              <input
                type="text"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder="Type a message..."
                style={{ flex: 1, background: "#1f2937", color: "white", border: "1px solid #374151", borderRadius: "8px", padding: "0.5rem 0.75rem", fontSize: "0.875rem" }}
              />
              <button type="submit" style={{ background: "#2563eb", color: "white", border: "none", borderRadius: "8px", padding: "0.5rem 0.75rem", cursor: "pointer" }}>
                <Send size={16} />
              </button>
            </form>
          </aside>
        )}
      </div>

      {/* Bottom Zoom Control Toolbar */}
      <footer style={{ padding: "0.85rem 1.25rem", background: "#111827", borderTop: "1px solid #1f2937", display: "flex", justifyContent: "center", alignItems: "center", gap: "0.75rem", flexWrap: "wrap" }}>
        <ZoomControlBtn
          onClick={toggleMute}
          active={!audioMuted}
          danger={audioMuted}
          icon={audioMuted ? <MicOff size={18} /> : <Mic size={18} />}
          label={audioMuted ? "Unmute" : "Mute"}
        />
        <ZoomControlBtn
          onClick={toggleVideo}
          active={!videoOff}
          danger={videoOff}
          icon={videoOff ? <VideoOff size={18} /> : <Video size={18} />}
          label={videoOff ? "Start Video" : "Stop Video"}
        />
        <ZoomControlBtn
          onClick={toggleScreenShare}
          active={screenSharing}
          highlight={screenSharing}
          icon={<MonitorUp size={18} />}
          label={screenSharing ? "Stop Share" : "Share Screen"}
        />
        <ZoomControlBtn
          onClick={() => {
            setShowChat((prev) => !prev)
            setUnreadChat(0)
          }}
          icon={<MessageSquare size={18} />}
          label={unreadChat > 0 ? `Chat (${unreadChat})` : "Chat"}
        />
        <ZoomControlBtn
          onClick={copyMeetingLink}
          icon={<Copy size={18} />}
          label={copied ? "Copied!" : "Invite"}
        />
        {currentUser?.role === "institution" && (
          <button
            type="button"
            onClick={handleMarkCompleted}
            style={{ background: "#16a34a", color: "white", border: "none", borderRadius: "10px", padding: "0.6rem 1rem", fontSize: "0.85rem", fontWeight: "600", cursor: "pointer", display: "flex", alignItems: "center", gap: "0.4rem" }}
          >
            <CheckCircle size={17} /> End & Complete
          </button>
        )}
        <button
          type="button"
          onClick={handleLeaveMeeting}
          style={{ background: "#dc2626", color: "white", border: "none", borderRadius: "10px", padding: "0.6rem 1.2rem", fontSize: "0.85rem", fontWeight: "600", cursor: "pointer", display: "flex", alignItems: "center", gap: "0.4rem" }}
        >
          <PhoneOff size={17} /> Leave
        </button>
      </footer>
    </div>
  )
}

function ZoomControlBtn({ onClick, icon, label, danger, highlight }) {
  return (
    <button
      type="button"
      onClick={onClick}
      style={{
        background: danger ? "#7f1d1d" : highlight ? "#16a34a" : "#1f2937",
        color: "white",
        border: "1px solid #374151",
        borderRadius: "10px",
        padding: "0.55rem 0.9rem",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: "0.2rem",
        cursor: "pointer",
        minWidth: "74px",
        fontSize: "0.75rem",
      }}
    >
      {icon}
      <span>{label}</span>
    </button>
  )
}

function RemoteVideoTile({ peer }) {
  const videoRef = useRef(null)

  useEffect(() => {
    if (videoRef.current && peer.stream) {
      videoRef.current.srcObject = peer.stream
    }
  }, [peer.stream])

  return (
    <div style={{ width: "100%", maxWidth: "780px", aspectRatio: "16/9", background: "#111827", borderRadius: "14px", overflow: "hidden", position: "relative", border: "1px solid #374151" }}>
      {peer.stream && !peer.videoOff ? (
        <video ref={videoRef} autoPlay playsInline style={{ width: "100%", height: "100%", objectFit: "cover" }} />
      ) : (
        <div style={{ height: "100%", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", color: "#cbd5e1" }}>
          <div style={{ width: "72px", height: "72px", borderRadius: "50%", background: "#2563eb", display: "flex", alignItems: "center", justifyContent: "center", fontSize: "1.75rem", fontWeight: "bold", marginBottom: "0.5rem" }}>
            {(peer.participant?.name || "P").charAt(0).toUpperCase()}
          </div>
          <span>{peer.participant?.name || "Participant"}</span>
        </div>
      )}
      <div style={{ position: "absolute", bottom: "10px", left: "10px", background: "rgba(0,0,0,0.65)", padding: "3px 10px", borderRadius: "6px", fontSize: "0.8rem", display: "flex", alignItems: "center", gap: "0.35rem" }}>
        {peer.audioMuted && <MicOff size={13} style={{ color: "#f87171" }} />}
        <span>{peer.participant?.name || "Participant"}</span>
      </div>
    </div>
  )
}
