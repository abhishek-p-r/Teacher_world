const Job = require("../models/Job")
const Application = require("../models/Application")
const InstitutionProfile = require("../models/InstitutionProfile")

const fetch = global.fetch || require('node-fetch')

const normalizeStringList = (value) => {
  if (Array.isArray(value)) {
    return value.map((item) => String(item || '').trim()).filter(Boolean)
  }
  if (typeof value === 'string') {
    return value.split('\n').map((item) => item.trim()).filter(Boolean)
  }
  return []
}

const normalizeOptionalDate = (value) => {
  if (!value || String(value).trim() === '') return undefined
  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime()) ? undefined : parsed
}

const normalizeOptionalNumber = (value, fallback = 0) => {
  if (value === undefined || value === null || String(value).trim() === '') return fallback
  const num = Number(value)
  return Number.isFinite(num) ? num : fallback
}

const normalizeEnumValue = (value, fallback) => {
  if (!value || String(value).trim() === '') return fallback
  return String(value).trim().toLowerCase()
}

async function geocodeFromAddressServer(pinCode, city, state) {
  let timer
  try {
    const parts = [pinCode, city, state].filter(Boolean).join(' ')
    if (!parts) return null
    const url = `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(parts)}&limit=1`
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null
    if (controller) {
      timer = setTimeout(() => controller.abort(), 5000)
    }
    const resp = await fetch(url, {
      headers: { 'User-Agent': 'TeacherWorld/1.0 (dev)', 'Accept-Language': 'en' },
      signal: controller ? controller.signal : undefined,
    })
    if (!resp.ok) return null
    const results = await resp.json()
    if (!results || results.length === 0) return null
    const r = results[0]
    const lat = Number.parseFloat(r.lat)
    const lng = Number.parseFloat(r.lon)
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null
    return { latitude: lat, longitude: lng }
  } catch (e) {
    console.error('[GEOCODE] Server geocode error:', e && e.message ? e.message : e)
    return null
  } finally {
    if (timer) clearTimeout(timer)
  }
}

exports.createJob = async (req, res) => {
  try {
    const {
      title,
      description,
      subject,
      qualifications,
      responsibilities,
      requirements,
      benefits,
      experienceRequired,
      jobType,
      salaryRange,
      city,
      state,
      location,
      pinCode,
      startDate,
      deadline,
      employmentType,
      latitude,
      longitude,
    } = req.body

    if (!title || !String(title).trim()) {
      return res.status(400).json({ message: "Job title is required" })
    }

    if (req.user && req.user.role && req.user.role !== "institution") {
      return res.status(403).json({ message: "Only institution accounts can post jobs." })
    }

    const institutionId = req.user && req.user.institutionProfileId // Set from middleware

    if (!institutionId) {
      return res.status(403).json({ message: "User is not associated with an institution profile. Please complete your institution profile before posting jobs." })
    }

    // Accept string coordinates and normalize
    const rawLatProvided = latitude !== undefined && latitude !== null && String(latitude).trim() !== ''
    const rawLngProvided = longitude !== undefined && longitude !== null && String(longitude).trim() !== ''
    let lat = rawLatProvided ? Number.parseFloat(latitude) : Number.NaN
    let lng = rawLngProvided ? Number.parseFloat(longitude) : Number.NaN

    if ((rawLatProvided && (!Number.isFinite(lat) || lat < -90 || lat > 90)) ||
        (rawLngProvided && (!Number.isFinite(lng) || lng < -180 || lng > 180))) {
      return res.status(400).json({ message: "Valid numeric latitude (-90 to 90) and longitude (-180 to 180) are required" })
    }

    // If coordinates missing, attempt server-side geocoding, then institution profile coordinates
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      const geo = await geocodeFromAddressServer(pinCode, city, state)
      if (geo && Number.isFinite(geo.latitude) && Number.isFinite(geo.longitude)) {
        lat = geo.latitude
        lng = geo.longitude
        console.log(`[GEOCODE] Resolved coords for job: lat=${lat}, lng=${lng}`)
      } else {
        const instProfile = await InstitutionProfile.findById(institutionId).select('coordinates').lean()
        if (
          instProfile?.coordinates &&
          Number.isFinite(Number(instProfile.coordinates.latitude)) &&
          Number.isFinite(Number(instProfile.coordinates.longitude))
        ) {
          lat = Number(instProfile.coordinates.latitude)
          lng = Number(instProfile.coordinates.longitude)
        }
      }
    }

    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      return res.status(400).json({ message: "Latitude and longitude are required" })
    }

    const requestedStatus =
      typeof req.body.status === "string" && req.body.status.trim().toLowerCase() === "inactive"
        ? "inactive"
        : "active"

    const jobData = {
      institutionId,
      title: String(title).trim(),
      description,
      subject,
      qualifications: normalizeStringList(qualifications),
      responsibilities: normalizeStringList(responsibilities),
      requirements: normalizeStringList(requirements),
      benefits: normalizeStringList(benefits),
      experienceRequired,
      jobType: normalizeEnumValue(jobType, "full-time"),
      salaryRange,
      city,
      state,
      location,
      pinCode,
      startDate: normalizeOptionalDate(startDate),
      deadline: normalizeOptionalDate(deadline),
      employmentType: normalizeEnumValue(employmentType, "full-time"),
      status: requestedStatus,
      institutionRating: normalizeOptionalNumber(req.body.institutionRating, 0),
      employeeCount: normalizeOptionalNumber(req.body.employeeCount, 0),
      coordinates: {
        type: "Point",
        coordinates: [lng, lat],
      },
    }

    const job = new Job(jobData)

    await job.save()
    res.status(201).json({ message: "Job created", job })
  } catch (error) {
    console.error("[CREATE-JOB] Error:", error.message)
    const status = error.name === "ValidationError" || error.name === "CastError" ? 400 : 500
    res.status(status).json({ message: error.message })
  }
}

exports.getJobs = async (req, res) => {
  try {
    const { city, state, pinCode, subject, search, status, skip = 0, limit = 10 } = req.query

    const normalizedStatusFilter = typeof status === "string" ? status.trim().toLowerCase() : ""
    const filter = {}

    if (city) filter.city = city
    if (state) filter.state = state
    if (pinCode) filter.pinCode = pinCode
    if (subject) filter.subject = subject
    if (search) {
      filter.$or = [{ title: { $regex: search, $options: "i" } }, { description: { $regex: search, $options: "i" } }]
    }

    // Exclude jobs belonging to deleted institutions
    const existingInstitutions = await InstitutionProfile.find({}).select("_id status").lean()
    const allInstIds = existingInstitutions.map((inst) => inst._id)
    const activeInstIds = existingInstitutions.filter((inst) => inst.status !== "inactive").map((inst) => inst._id)
    const inactiveInstIds = existingInstitutions.filter((inst) => inst.status === "inactive").map((inst) => inst._id)

    if (normalizedStatusFilter === "active") {
      filter.institutionId = { $in: activeInstIds }
      filter.status = "active"
    } else if (normalizedStatusFilter === "inactive" || normalizedStatusFilter === "not-active") {
      const inactiveCondition = {
        $or: [
          { institutionId: { $in: allInstIds }, status: { $in: ["inactive", "closed"] } },
          { institutionId: { $in: inactiveInstIds }, status: { $in: ["active", "inactive", "closed"] } },
        ],
      }
      if (filter.$or) {
        const searchOr = filter.$or
        delete filter.$or
        filter.$and = [{ $or: searchOr }, inactiveCondition]
      } else {
        filter.$or = inactiveCondition.$or
      }
    } else if (normalizedStatusFilter) {
      filter.institutionId = { $in: allInstIds }
      filter.status = normalizedStatusFilter
    } else {
      filter.institutionId = { $in: allInstIds }
      filter.status = { $in: ["active", "inactive", "closed"] }
    }

    const parsedSkip = Math.max(0, Number.parseInt(skip) || 0)
    const parsedLimit = Math.max(1, Number.parseInt(limit) || 10)

    const rawJobs = await Job.find(filter)
      .populate("institutionId", "institutionName phoneNumber photo status")
      .skip(parsedSkip)
      .limit(parsedLimit)
      .sort({ createdAt: -1 })

    const jobs = rawJobs
      .filter((job) => Boolean(job.institutionId))
      .map((job) => {
        const obj = job.toObject()
        const isInstitutionActive = obj.institutionId?.status !== "inactive"
        const isJobActive = obj.status === "active"
        obj.canApply = isInstitutionActive && isJobActive
        obj.effectiveStatus = obj.canApply ? "active" : "inactive"
        return obj
      })

    const total = await Job.countDocuments(filter)

    res.json({ jobs, total, pages: Math.ceil(total / parsedLimit) })
  } catch (error) {
    res.status(500).json({ message: error.message })
  }
}

exports.getJobById = async (req, res) => {
  try {
    const job = await Job.findById(req.params.id).populate(
      "institutionId",
      "institutionName phoneNumber photo description status"
    )

    if (!job || !job.institutionId) {
      return res.status(404).json({ message: "Job not found or institution has been deleted" })
    }

    // Increment view count automatically
    job.viewCount += 1
    await job.save()

    const obj = job.toObject()
    const isInstitutionActive = obj.institutionId?.status !== "inactive"
    const isJobActive = obj.status === "active"
    obj.canApply = isInstitutionActive && isJobActive
    obj.effectiveStatus = obj.canApply ? "active" : "inactive"

    res.json(obj)
  } catch (error) {
    res.status(500).json({ message: error.message })
  }
}

exports.nearbyJobs = async (req, res) => {
  try {
    const { latitude, longitude, radius = 50 } = req.query

    console.log(`[NEARBY-JOBS] Request: lat=${latitude}, lng=${longitude}, radius=${radius}`)

    if (latitude === undefined || longitude === undefined) {
      return res.status(400).json({ message: "Latitude and longitude are required" })
    }

    const existingInstitutions = await InstitutionProfile.find({}).select("_id").lean()
    const instIds = existingInstitutions.map((inst) => inst._id)

    const rawJobs = await Job.find({
      status: { $in: ["active", "inactive", "closed"] },
      institutionId: { $in: instIds },
      coordinates: {
        $near: {
          $geometry: {
            type: "Point",
            coordinates: [Number.parseFloat(longitude), Number.parseFloat(latitude)],
          },
          $maxDistance: Number.parseInt(radius) * 1000, // Convert km to meters
        },
      },
    }).populate("institutionId", "institutionName phoneNumber photo status")

    const jobs = rawJobs
      .filter((job) => Boolean(job.institutionId))
      .map((job) => {
        const obj = job.toObject()
        const isInstitutionActive = obj.institutionId?.status !== "inactive"
        const isJobActive = obj.status === "active"
        obj.canApply = isInstitutionActive && isJobActive
        obj.effectiveStatus = obj.canApply ? "active" : "inactive"
        return obj
      })

    console.log(`[NEARBY-JOBS] Found ${jobs.length} nearby jobs`)

    res.json({ jobs })
  } catch (error) {
    console.error(`[NEARBY-JOBS] Error:`, error.message)
    res.status(500).json({ message: error.message })
  }
}

exports.updateJob = async (req, res) => {
  try {
    const {
      title,
      description,
      subject,
      qualifications,
      responsibilities,
      requirements,
      benefits,
      experienceRequired,
      jobType,
      salaryRange,
      city,
      state,
      location,
      pinCode,
      startDate,
      deadline,
      employmentType,
      status,
      latitude,
      longitude,
    } = req.body
    const institutionId = req.user.institutionProfileId

    const job = await Job.findOne({ _id: req.params.id, institutionId })
    if (!job) {
      return res.status(404).json({ message: "Job not found or not owned by institution" })
    }

    // Update fields
    if (title !== undefined) job.title = String(title).trim()
    if (description !== undefined) job.description = description
    if (subject !== undefined) job.subject = subject
    if (qualifications !== undefined) job.qualifications = normalizeStringList(qualifications)
    if (responsibilities !== undefined) job.responsibilities = normalizeStringList(responsibilities)
    if (requirements !== undefined) job.requirements = normalizeStringList(requirements)
    if (benefits !== undefined) job.benefits = normalizeStringList(benefits)
    if (experienceRequired !== undefined) job.experienceRequired = experienceRequired
    if (jobType !== undefined) job.jobType = normalizeEnumValue(jobType, job.jobType || "full-time")
    if (salaryRange !== undefined) job.salaryRange = salaryRange
    if (city !== undefined) job.city = city
    if (state !== undefined) job.state = state
    if (location !== undefined) job.location = location
    if (pinCode !== undefined) job.pinCode = pinCode
    if (startDate !== undefined) job.startDate = normalizeOptionalDate(startDate)
    if (deadline !== undefined) job.deadline = normalizeOptionalDate(deadline)
    if (employmentType !== undefined) job.employmentType = normalizeEnumValue(employmentType, job.employmentType || "full-time")
    if (status !== undefined) {
      const normalizedStatus = String(status).trim().toLowerCase()
      if (["active", "inactive", "closed", "archived"].includes(normalizedStatus)) {
        job.status = normalizedStatus
      }
    }
    if (req.body.institutionRating !== undefined) job.institutionRating = normalizeOptionalNumber(req.body.institutionRating, job.institutionRating || 0)
    if (req.body.employeeCount !== undefined) job.employeeCount = normalizeOptionalNumber(req.body.employeeCount, job.employeeCount || 0)

    if (latitude !== undefined || longitude !== undefined) {
      const lat = latitude !== undefined && latitude !== null && String(latitude).trim() !== '' ? Number.parseFloat(latitude) : Number.NaN
      const lng = longitude !== undefined && longitude !== null && String(longitude).trim() !== '' ? Number.parseFloat(longitude) : Number.NaN
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
        return res.status(400).json({ message: "Valid numeric latitude (-90 to 90) and longitude (-180 to 180) are required" })
      }
      job.coordinates = {
        type: "Point",
        coordinates: [lng, lat],
      }
    }

    await job.save()
    res.json({ message: "Job updated", job })
  } catch (error) {
    console.error("[UPDATE-JOB] Error:", error.message)
    const status = error.name === "ValidationError" || error.name === "CastError" ? 400 : 500
    res.status(status).json({ message: error.message })
  }
}

exports.getJobsByInstitution = async (req, res) => {
  try {
    const institutionId = req.user.institutionProfileId // Set from middleware

    const jobs = await Job.find({ institutionId }).sort({ createdAt: -1 })

    // Get application counts for each job
    const jobsWithApplications = await Promise.all(
      jobs.map(async (job) => {
        const applicationCount = await Application.countDocuments({ jobId: job._id })
        return {
          id: job._id,
          title: job.title,
          applications: applicationCount,
          status: job.status,
          posted: job.createdAt.toLocaleDateString(),
          deadline: job.deadline ? new Date(job.deadline).toLocaleDateString() : null,
          subject: job.subject,
          city: job.city,
          state: job.state,
          salaryRange: job.salaryRange,
          experienceRequired: job.experienceRequired,
        }
      })
    )

    res.json(jobsWithApplications)
  } catch (error) {
    res.status(500).json({ message: error.message })
  }
}

exports.deleteJob = async (req, res) => {
  try {
    const institutionId = req.user.institutionProfileId

    const job = await Job.findOneAndDelete({ _id: req.params.id, institutionId })
    if (!job) {
      return res.status(404).json({ message: "Job not found or not owned by institution" })
    }

    // Optionally delete related applications
    await Application.deleteMany({ jobId: req.params.id })

    res.json({ message: "Job deleted successfully" })
  } catch (error) {
    res.status(500).json({ message: error.message })
  }
}
