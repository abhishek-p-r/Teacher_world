const mongoose = require("mongoose")

const jobSchema = new mongoose.Schema({
  institutionId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "InstitutionProfile",
    required: true,
  },
  title: {
    type: String,
    required: true,
  },
  description: String,
  subject: String,
  qualifications: [String],
  responsibilities: [String],
  requirements: [String],
  benefits: [String],
  experienceRequired: String,
  jobType: {
    type: String,
    enum: ["full-time", "part-time", "contract", "temporary", "teaching", "internship", "freelance", "remote"],
    lowercase: true,
    trim: true,
    default: "full-time",
  },
  salaryRange: String,

  // Location
  city: String,
  state: String,
  location: String,
  pinCode: String,
  coordinates: {
    type: {
      type: String,
      enum: ['Point'],
      default: 'Point',
    },
    coordinates: {
      type: [Number],  // [longitude, latitude]
      required: true,
      validate: {
        validator: function (val) {
          return (
            Array.isArray(val) &&
            val.length === 2 &&
            Number.isFinite(val[0]) &&
            Number.isFinite(val[1]) &&
            val[0] >= -180 &&
            val[0] <= 180 &&
            val[1] >= -90 &&
            val[1] <= 90
          );
        },
        message: 'Valid [longitude, latitude] coordinates are required',
      },
    }
  },

  // Details
  employmentType: {
    type: String,
    enum: ["full-time", "part-time", "contract", "temporary", "internship", "freelance", "remote"],
    lowercase: true,
    trim: true,
    default: "full-time",
  },
  salary: {
    min: Number,
    max: Number,
    currency: String,
  },

  // Dates
  startDate: Date,
  deadline: Date,

  status: {
    type: String,
    enum: ["active", "inactive", "closed", "archived"],
    lowercase: true,
    trim: true,
    default: "active",
  },

  // Automatic counters
  viewCount: {
    type: Number,
    default: 0,
  },
  applicationCount: {
    type: Number,
    default: 0,
  },

  // Institution details for display
  institutionRating: {
    type: Number,
    min: 0,
    max: 5,
    default: 0,
  },
  employeeCount: {
    type: Number,
    default: 0,
  },

  createdAt: {
    type: Date,
    default: Date.now,
  },
})

// Create sparse geospatial index for coordinates so jobs without coordinates still save cleanly
jobSchema.index({ coordinates: "2dsphere" }, { sparse: true })

module.exports = mongoose.model("Job", jobSchema)
