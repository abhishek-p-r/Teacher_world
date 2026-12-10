 const Application = require("../models/Application")
const { sendStatusUpdate } = require("../config/mailer")
const User = require("../models/User")
const Job = require("../models/Job")
const TeacherProfile = require("../models/TeacherProfile")
const Interview = require("../models/Interview")
const zoomController = require("./zoomController")
const { logActivity } = require("../lib/activityLogger")

const getFrontendBaseUrl = () =>
  String(process.env.FRONTEND_URL || "https://teacher-world.vercel.app")
    .split(",")[0]
    .trim()
    .replace(/\/+$/, "")

const resolveAbsoluteZoomUrl = (url) => {
  if (!url) return ""
  if (/^https?:\/\//i.test(url)) return url
  return `${getFrontendBaseUrl()}${url.startsWith("/") ? url : `/${url}`}`
}

exports.applyJob = async (req, res) => {
  try {
    const { jobId, coverLetter } = req.body
    const userId = req.user.userId

    if (!jobId) {
      return res.status(400).json({ message: "Job ID is required" })
    }

    if (req.user.role && req.user.role !== "teacher") {
      return res.status(403).json({ message: "Only teachers can apply for jobs" })
    }

    // Get teacher profile
    const teacherProfile = await TeacherProfile.findOne({ userId })
    if (!teacherProfile) {
      return res.status(404).json({ message: "Teacher profile not found" })
    }

    // Check if already applied
    const existingApp = await Application.findOne({ jobId, teacherId: teacherProfile._id })
    if (existingApp) {
      return res.status(400).json({
        message: "Already applied to this job",
        alreadyApplied: true,
        applicationId: existingApp._id,
      })
    }

    // Fetch the job to get the institutionId
    const job = await Job.findById(jobId)
    if (!job) {
      return res.status(404).json({ message: "Job not found" })
    }

    // Ensure the institution exists and both job and institution are active
    const InstitutionProfile = require("../models/InstitutionProfile")
    const institution = await InstitutionProfile.findById(job.institutionId)
    if (!institution) {
      return res.status(404).json({ message: "This institution no longer exists" })
    }

    if (job.status !== "active" || institution.status === "inactive") {
      return res.status(400).json({
        message: "This job is currently not active and not accepting applications.",
        notActive: true,
      })
    }

    const application = new Application({
      jobId,
      teacherId: teacherProfile._id,
      institutionId: job.institutionId,
      coverLetter,
      statusHistory: [{ status: "applied" }],
    })

    await application.save()

    // Increment application count on job automatically
    await Job.findByIdAndUpdate(jobId, { $inc: { applicationCount: 1 } })

    // Log user application action
    await logActivity({ userId, action: "job.apply", targetType: "Job", targetId: jobId, req })

    // Send confirmation email to teacher and alert email to institution
    let emailStatus = { attempted: false, sent: false, recipient: null, error: null }
    try {
      const teacherUser = teacherProfile.userId ? await User.findById(teacherProfile.userId) : null
      const teacherEmail = teacherUser?.email || teacherProfile?.email || ""
      if (teacherEmail) {
        const resTeacher = await sendStatusUpdate(
          teacherEmail,
          job.title,
          "applied",
          "Your application has been submitted successfully.",
          institution.institutionName || "",
          teacherProfile.name || "Teacher",
          {
            subject: `Application Submitted - ${job.title}`,
            heading: "Application Submitted Successfully",
            introHtml: `Thank you for applying for <strong>${job.title}</strong> at <strong>${institution.institutionName || "the institution"}</strong>.`,
            textSummary: `Your application for ${job.title} at ${institution.institutionName || "the institution"} has been received.`,
          }
        )
        emailStatus = {
          attempted: true,
          sent: Boolean(resTeacher?.success),
          recipient: teacherEmail,
          provider: resTeacher?.provider || null,
          error: resTeacher?.success ? null : (resTeacher?.error || "Email delivery failed"),
        }
      }

      const instUser = institution.userId ? await User.findById(institution.userId) : null
      const instEmail = instUser?.email || institution.email || ""
      if (instEmail) {
        await sendStatusUpdate(
          instEmail,
          job.title,
          "applied",
          coverLetter ? `Cover Letter:\n${coverLetter}` : "A new candidate applied for this position.",
          institution.institutionName || "",
          institution.institutionName || "Hiring Team",
          {
            subject: `New Application Received - ${job.title} (${teacherProfile.name || "Teacher"})`,
            heading: "New Candidate Application Received",
            introHtml: `<strong>${teacherProfile.name || "A teacher"}</strong> has applied for <strong>${job.title}</strong>.`,
            textSummary: `${teacherProfile.name || "A teacher"} applied for ${job.title}.`,
          }
        )
      }
    } catch (mailErr) {
      console.error("[APPLY-JOB-EMAIL] Error:", mailErr.message)
    }

    res.status(201).json({ message: "Application submitted", application, emailStatus })
  } catch (error) {
    if (error.code === 11000) {
      return res.status(400).json({ message: "Already applied to this job", alreadyApplied: true })
    }
    res.status(500).json({ message: error.message })
  }
}

exports.getMyApplications = async (req, res) => {
  try {
    const userId = req.user.userId

    // Get teacher profile
    const teacherProfile = await TeacherProfile.findOne({ userId })
    if (!teacherProfile) {
      return res.status(404).json({ message: "Teacher profile not found" })
    }

    const applications = await Application.find({ teacherId: teacherProfile._id })
      .populate({
        path: "jobId",
        populate: { path: "institutionId", select: "institutionName phoneNumber photo" },
      })
      .populate({
        path: "teacherId",
        model: "TeacherProfile",
        select: "name experience subjects",
      })
      .sort({ appliedAt: -1 })

    res.json(applications)
  } catch (error) {
    res.status(500).json({ message: error.message })
  }
}

exports.getApplicationsForJob = async (req, res) => {
  try {
    const { jobId } = req.params

    const applications = await Application.find({ jobId }).populate("teacherId").sort({ appliedAt: -1 })

    res.json(applications)
  } catch (error) {
    res.status(500).json({ message: error.message })
  }
}

exports.getApplicationsForInstitution = async (req, res) => {
  try {
    const userId = req.user.userId

    // Get institution profile
    const InstitutionProfile = require("../models/InstitutionProfile")
    const institutionProfile = await InstitutionProfile.findOne({ userId })
    if (!institutionProfile) {
      return res.status(404).json({ message: "Institution profile not found" })
    }

    // Find all jobs posted by this institution
    const jobs = await Job.find({ institutionId: institutionProfile._id })
    const jobIds = jobs.map(job => job._id)

    // Find all applications for these jobs
    const applications = await Application.find({ jobId: { $in: jobIds } })
      .populate({
        path: "jobId",
        select: "title subject city state"
      })
      .populate({
        path: "teacherId",
        model: "TeacherProfile",
        select: "resumeUrl experience name subjects photo userId",
      })
      .sort({ appliedAt: -1 })

    res.json(applications)
  } catch (error) {
    res.status(500).json({ message: error.message })
  }
}

exports.updateApplicationStatus = async (req, res) => {
  try {
    const { applicationId } = req.params
    const { status, notes, scheduledDate, interviewerName, customMeetingUrl } = req.body
    const userId = req.user.userId

    const application = await Application.findById(applicationId)
    if (!application) {
      return res.status(404).json({ message: "Application not found" })
    }

    // Get institution profile to verify authorization
    const InstitutionProfile = require("../models/InstitutionProfile")
    const institutionProfile = await InstitutionProfile.findOne({ userId })
    if (!institutionProfile) {
      return res.status(403).json({ message: "Institution profile not found" })
    }

    // Check if the application belongs to a job posted by this institution
    const job = await Job.findById(application.jobId)
    if (!job || job.institutionId.toString() !== institutionProfile._id.toString()) {
      return res.status(403).json({ message: "Not authorized to update this application" })
    }

    // Validate status transitions
    const validStatuses = ['applied', 'viewed', 'shortlisted', 'interview-scheduled', 'accepted', 'rejected']
    if (!validStatuses.includes(status)) {
      return res.status(400).json({ message: "Invalid status" })
    }

    application.status = status
    application.statusHistory.push({ status, notes, updatedBy: userId })

    await application.save()

    // Automatically create or update a joinable Zoom Interview record when status is "interview-scheduled"
    let scheduledInterview = null
    if (status === "interview-scheduled") {
      try {
        const parsedDate = scheduledDate ? new Date(scheduledDate) : new Date(Date.now() + 24 * 60 * 60 * 1000)
        const finalDate = Number.isNaN(parsedDate.getTime())
          ? new Date(Date.now() + 24 * 60 * 60 * 1000)
          : parsedDate
        const externalLink =
          typeof customMeetingUrl === "string" && /^https?:\/\//i.test(customMeetingUrl.trim())
            ? customMeetingUrl.trim()
            : null

        scheduledInterview = await Interview.findOne({
          teacher: application.teacherId,
          institution: institutionProfile._id,
          jobId: application.jobId,
          status: { $in: ["pending", "scheduled", "accepted", "rescheduled"] },
        })

        if (!scheduledInterview) {
          scheduledInterview = new Interview({
            teacher: application.teacherId,
            institution: institutionProfile._id,
            jobId: application.jobId,
            position: job.title,
            scheduledDate: finalDate,
            status: "accepted",
            notes: notes || "",
            interviewerName: interviewerName || institutionProfile.institutionName || "Hiring Team",
            interviewType: "zoom",
            meetingMode: externalLink ? "zoom-external" : "in-app",
            actionHistory: [
              {
                action: "scheduled",
                status: "accepted",
                actorRole: "institution",
                note: notes || "Interview scheduled from application review",
                timestamp: new Date(),
              },
            ],
          })
          await scheduledInterview.save()
        } else {
          scheduledInterview.scheduledDate = finalDate
          if (notes) scheduledInterview.notes = notes
          if (interviewerName) scheduledInterview.interviewerName = interviewerName
          scheduledInterview.status = "accepted"
          scheduledInterview.interviewType = "zoom"
          scheduledInterview.actionHistory = [
            ...(scheduledInterview.actionHistory || []),
            {
              action: "rescheduled",
              status: "accepted",
              actorRole: "institution",
              note: notes || "Interview updated from application review",
              timestamp: new Date(),
            },
          ]
        }

        if (externalLink) {
          scheduledInterview.zoomJoinUrl = externalLink
          scheduledInterview.meetingMode = "zoom-external"
          await scheduledInterview.save()
        } else {
          let meetingData = null
          const mockReq = {
            body: {
              topic: `Interview - ${job.title}`,
              startTime: finalDate.toISOString(),
              duration: 60,
              interviewId: scheduledInterview._id,
            },
          }
          const mockRes = {
            status: () => ({
              json: (data) => {
                meetingData = data
                return data
              },
            }),
          }
          await zoomController.createMeeting(mockReq, mockRes)
          const createdMeeting = meetingData?.meeting
          scheduledInterview.zoomMeetingId = String(createdMeeting?.meetingId || createdMeeting?.id || scheduledInterview._id)
          scheduledInterview.zoomJoinUrl = createdMeeting?.joinUrl || `/zoom/${scheduledInterview._id}`
          scheduledInterview.meetingMode = createdMeeting?.mode === "in-app" ? "in-app" : "zoom-external"
          await scheduledInterview.save()
        }
      } catch (interviewErr) {
        console.error("[INTERVIEW-AUTO-CREATE] Error:", interviewErr.message)
      }
    }

    // Send email notification to teacher before responding so delivery status is accurately reported
    const teacherProfile = application.teacherId ? await TeacherProfile.findById(application.teacherId) : null
    const teacherUser = teacherProfile?.userId ? await User.findById(teacherProfile.userId) : null
    const InstitutionProfileLookup = require("../models/InstitutionProfile")
    const institution = (await InstitutionProfileLookup.findById(job.institutionId)) || institutionProfile
    const institutionName = institution?.institutionName || institutionProfile?.institutionName || ""
    const recipientEmail = teacherUser?.email || teacherProfile?.email || ""

    let emailStatus = {
      attempted: false,
      sent: false,
      recipient: recipientEmail || null,
      provider: null,
      error: recipientEmail ? null : "No valid email address found for applicant",
    }

    if (recipientEmail) {
      console.log("[EMAIL NOTIFICATION] Sending status update email to:", recipientEmail)
      try {
        const emailResult = await sendStatusUpdate(
          recipientEmail,
          job.title,
          status,
          notes,
          institutionName,
          teacherProfile?.name || "Teacher",
          {
            institutionLogo: institution?.photo || "",
            interviewDate: scheduledInterview?.scheduledDate || null,
            zoomUrl: scheduledInterview?.zoomJoinUrl ? resolveAbsoluteZoomUrl(scheduledInterview.zoomJoinUrl) : "",
            interviewerName: scheduledInterview?.interviewerName || "",
          }
        )
        if (emailResult && emailResult.success) {
          console.log(`[EMAIL NOTIFICATION] Email sent via ${emailResult.provider || "mailer"} to: ${recipientEmail}`)
          emailStatus = {
            attempted: true,
            sent: true,
            recipient: recipientEmail,
            provider: emailResult.provider || null,
            error: null,
          }
        } else {
          const failureReason = emailResult?.error || "All configured email providers failed"
          console.error(`[EMAIL NOTIFICATION] Delivery failed for ${recipientEmail}:`, failureReason, emailResult?.attempts || [])
          emailStatus = {
            attempted: true,
            sent: false,
            recipient: recipientEmail,
            provider: null,
            error: failureReason,
          }
        }
      } catch (emailError) {
        console.error("[EMAIL NOTIFICATION] Unexpected error sending email:", emailError)
        emailStatus = {
          attempted: true,
          sent: false,
          recipient: recipientEmail,
          provider: null,
          error: emailError.message,
        }
      }
    } else {
      console.warn("[EMAIL NOTIFICATION] No valid email found for teacher:", teacherProfile ? teacherProfile._id : application.teacherId)
    }

    res.json({ message: "Status updated", application, interview: scheduledInterview, emailStatus })

    // Send in-app welcome message, Socket.io events, and activity log
    try {
      // Send automatic message if status is accepted
      if (status === "accepted" && teacherProfile?.userId) {
        const Message = require("../models/Message")
        const welcomeMessage = new Message({
          senderId: institutionProfile.userId, // Institution's user ID
          receiverId: teacherProfile.userId, // Teacher's user ID
          applicationId: application._id,
          content: `Congratulations! Your application for the ${job.title} position at ${institutionName || "the institution"} has been accepted. Please check your messages for further details.`,
          messageType: "text",
        })
        await welcomeMessage.save()

        // Emit message via Socket.io
        const io = global.io
        if (io) {
          io.to(teacherProfile.userId.toString()).emit("new_message", {
            ...welcomeMessage.toObject(),
            senderId: institutionProfile.userId,
            receiverId: teacherProfile.userId,
          })
        }
      }

      // Emit real-time update to teacher via Socket.io
      const io = global.io
      if (io && teacherProfile?.userId) {
        io.to(teacherProfile.userId.toString()).emit("application_status_updated", {
          applicationId: application._id,
          newStatus: status,
          jobTitle: job.title,
          institutionName,
          updatedAt: application.updatedAt
        })

        if (status === "interview-scheduled") {
          // Emit interview scheduled event to teacher
          io.to(teacherProfile.userId.toString()).emit("interview_scheduled", {
            applicationId: application._id,
            interviewId: scheduledInterview?._id,
            jobTitle: job.title,
            institutionName,
            scheduledAt: scheduledInterview?.scheduledDate || application.updatedAt,
            zoomJoinUrl: scheduledInterview?.zoomJoinUrl || null,
          })
        }
      }

      // Log activity
      await logActivity({
        userId,
        action: "application.status_update",
        targetType: "Application",
        targetId: applicationId,
        req,
        details: { oldStatus: application.statusHistory[application.statusHistory.length - 2]?.status, newStatus: status }
      })
    } catch (asyncError) {
      console.error("[ASYNC STATUS UPDATE] Error processing notifications or socket emissions:", asyncError)
    }
  } catch (error) {
    res.status(500).json({ message: error.message })
  }
}

exports.updateApplication = async (req, res) => {
  try {
    const { applicationId } = req.params
    const { coverLetter } = req.body
    const userId = req.user.userId

    // Get teacher profile
    const teacherProfile = await TeacherProfile.findOne({ userId })
    if (!teacherProfile) {
      return res.status(404).json({ message: "Teacher profile not found" })
    }

    const application = await Application.findOne({ _id: applicationId, teacherId: teacherProfile._id })
    if (!application) {
      return res.status(404).json({ message: "Application not found or not authorized" })
    }

    // Only allow updates if status is still "applied"
    if (application.status !== "applied") {
      return res.status(400).json({ message: "Cannot update application that has been reviewed" })
    }

    application.coverLetter = coverLetter
    await application.save()

    let emailStatus = { attempted: false, sent: false, recipient: null, error: null }
    try {
      const job = await Job.findById(application.jobId)
      const InstitutionProfile = require("../models/InstitutionProfile")
      const institution = job ? await InstitutionProfile.findById(job.institutionId) : null
      const instUser = institution?.userId ? await User.findById(institution.userId) : null
      const instEmail = instUser?.email || institution?.email || ""
      if (instEmail && job) {
        const resInst = await sendStatusUpdate(
          instEmail,
          job.title,
          application.status,
          coverLetter ? `Updated Cover Letter:\n${coverLetter}` : "Applicant updated their application details.",
          institution?.institutionName || "",
          institution?.institutionName || "Hiring Team",
          {
            subject: `Application Updated - ${job.title} (${teacherProfile.name || "Teacher"})`,
            heading: "Candidate Application Updated",
            introHtml: `<strong>${teacherProfile.name || "An applicant"}</strong> updated their application for <strong>${job.title}</strong>.`,
            textSummary: `${teacherProfile.name || "An applicant"} updated their application for ${job.title}.`,
          }
        )
        emailStatus = {
          attempted: true,
          sent: Boolean(resInst?.success),
          recipient: instEmail,
          provider: resInst?.provider || null,
          error: resInst?.success ? null : (resInst?.error || "Email delivery failed"),
        }
      }
    } catch (mailErr) {
      console.error("[UPDATE-APPLICATION-EMAIL] Error:", mailErr.message)
    }

    res.json({ message: "Application updated", application, emailStatus })
  } catch (error) {
    res.status(500).json({ message: error.message })
  }
}

exports.deleteApplication = async (req, res) => {
  try {
    const { applicationId } = req.params
    const userId = req.user.userId

    // Get teacher profile
    const teacherProfile = await TeacherProfile.findOne({ userId })
    if (!teacherProfile) {
      return res.status(404).json({ message: "Teacher profile not found" })
    }

    const application = await Application.findOne({ _id: applicationId, teacherId: teacherProfile._id })
    if (!application) {
      return res.status(404).json({ message: "Application not found or not authorized" })
    }

    // Allow deletion even with associated interviews or messages

    // Allow deletion for all statuses
    // Decrement application count on job
    await Job.findByIdAndUpdate(application.jobId, { $inc: { applicationCount: -1 } })

    await Application.findByIdAndDelete(applicationId)

    res.json({ message: "Application deleted successfully" })
  } catch (error) {
    res.status(500).json({ message: error.message })
  }
}

exports.deleteApplicationByInstitution = async (req, res) => {
  try {
    const { applicationId } = req.params
    const institutionProfileId = req.user.institutionProfileId

    if (!institutionProfileId) {
      return res.status(403).json({ message: "Institution profile not found" })
    }

    const application = await Application.findById(applicationId)
    if (!application) {
      return res.status(404).json({ message: "Application not found" })
    }

    // Check if the application belongs to a job posted by this institution
    const job = await Job.findById(application.jobId)
    if (!job || job.institutionId.toString() !== institutionProfileId.toString()) {
      return res.status(403).json({ message: "Not authorized to delete this application" })
    }

    // Only allow deletion if status is 'applied'
    if (application.status !== 'applied') {
      return res.status(400).json({ message: "Can only delete applications with 'applied' status" })
    }

    // Decrement application count on job
    await Job.findByIdAndUpdate(application.jobId, { $inc: { applicationCount: -1 } })

    await Application.findByIdAndDelete(applicationId)

    res.json({ message: "Application deleted successfully" })
  } catch (error) {
    res.status(500).json({ message: error.message })
  }
}

exports.getInstitutionStats = async (req, res) => {
  try {
    const userId = req.user.userId

    // Get institution profile
    const InstitutionProfile = require("../models/InstitutionProfile")
    const institutionProfile = await InstitutionProfile.findOne({ userId })
    if (!institutionProfile) {
      return res.status(404).json({ message: "Institution profile not found" })
    }

    // Find all jobs posted by this institution
    const jobs = await Job.find({ institutionId: institutionProfile._id })
    const jobIds = jobs.map(job => job._id)

    // Aggregate stats from applications
    const stats = await Application.aggregate([
      { $match: { jobId: { $in: jobIds } } },
      {
        $group: {
          _id: "$status",
          count: { $sum: 1 }
        }
      }
    ])

    // Convert to object format
    const statsObj = {
      applied: 0,
      viewed: 0,
      shortlisted: 0,
      interviewed: 0,
      accepted: 0,
      rejected: 0,
    }

    stats.forEach(stat => {
      if (stat._id === 'applied') statsObj.applied = stat.count
      else if (stat._id === 'viewed') statsObj.viewed = stat.count
      else if (stat._id === 'shortlisted') statsObj.shortlisted = stat.count
      else if (stat._id === 'interview-scheduled') statsObj.interviewed = stat.count
      else if (stat._id === 'accepted') statsObj.accepted = stat.count
      else if (stat._id === 'rejected') statsObj.rejected = stat.count
    })

    res.json(statsObj)
  } catch (error) {
    res.status(500).json({ message: error.message })
  }
}
