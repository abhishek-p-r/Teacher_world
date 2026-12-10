const Interview = require('../models/Interview');
const User = require('../models/User');
const zoomController = require('./zoomController');
const { sendStatusUpdate } = require('../config/mailer');

const INTERVIEW_POPULATE = [
  {
    path: 'teacher',
    select: 'name email phone photo bio experience subjects classesLevel specializations skills degrees resumeUrl expectedSalary city state country currentAddress userId',
    populate: { path: 'userId', select: 'email' },
  },
  {
    path: 'institution',
    select: 'institutionName phoneNumber photo address city state country type website userId',
    populate: { path: 'userId', select: 'email' },
  },
  {
    path: 'jobId',
    select: 'title subject jobType employmentType salaryRange salary experienceRequired location city state status',
  },
];

const getFrontendBaseUrl = () =>
  String(process.env.FRONTEND_URL || 'https://teacher-world.vercel.app')
    .split(',')[0]
    .trim()
    .replace(/\/+$/, '');

const resolveAbsoluteZoomUrl = (url) => {
  if (!url) return '';
  if (/^https?:\/\//i.test(url)) return url;
  return `${getFrontendBaseUrl()}${url.startsWith('/') ? url : `/${url}`}`;
};

const notifyTeacherInterviewEmail = async (interview, heading, statusLabel) => {
  try {
    const teacherUser = interview.teacher?.userId ? await User.findById(interview.teacher.userId) : null;
    const recipientEmail = teacherUser?.email || interview.teacher?.email || '';
    if (!recipientEmail) {
      return { attempted: false, sent: false, recipient: null, error: 'No email found for teacher' };
    }
    const instName = interview.institution?.institutionName || 'Institution';
    const zoomUrl = resolveAbsoluteZoomUrl(interview.zoomJoinUrl || `/zoom/${interview._id}`);
    const resEmail = await sendStatusUpdate(
      recipientEmail,
      interview.position || 'Teaching Position',
      statusLabel || interview.status || 'scheduled',
      interview.notes || '',
      instName,
      interview.teacher?.name || 'Teacher',
      {
        heading,
        subject: `${heading} - ${interview.position || 'TeacherWorld'}`,
        interviewDate: interview.scheduledDate,
        zoomUrl,
        interviewerName: interview.interviewerName || '',
      }
    );
    return {
      attempted: true,
      sent: Boolean(resEmail?.success),
      recipient: recipientEmail,
      provider: resEmail?.provider || null,
      error: resEmail?.success ? null : (resEmail?.error || 'Email delivery failed'),
    };
  } catch (err) {
    console.error('[INTERVIEW-EMAIL] Failed:', err.message);
    return { attempted: true, sent: false, recipient: null, error: err.message };
  }
};

// Create new interview
exports.scheduleInterview = async (req, res) => {
  try {
    const {
      teacher,
      institution,
      scheduledDate,
      jobId,
      position,
      notes,
      interviewerName,
      customMeetingUrl,
      zoomJoinUrl,
      status,
    } = req.body;

    // Validate required fields
    if (!teacher || !institution || !scheduledDate) {
      return res.status(400).json({ message: 'Teacher, institution, and scheduled date are required' });
    }

    const parsedDate = new Date(scheduledDate);
    if (Number.isNaN(parsedDate.getTime())) {
      return res.status(400).json({ message: 'Valid scheduled date is required' });
    }

    const externalLink =
      typeof (customMeetingUrl || zoomJoinUrl) === 'string' &&
      /^https?:\/\//i.test((customMeetingUrl || zoomJoinUrl).trim())
        ? (customMeetingUrl || zoomJoinUrl).trim()
        : null;

    // Create interview with Zoom integration
    const initialStatus = ['pending', 'scheduled', 'accepted'].includes(status) ? status : 'accepted';
    const interview = new Interview({
      teacher,
      institution,
      scheduledDate: parsedDate,
      jobId,
      position,
      notes,
      interviewerName,
      status: initialStatus,
      interviewType: 'zoom',
      meetingMode: externalLink ? 'zoom-external' : 'in-app',
      zoomJoinUrl: externalLink || undefined,
      actionHistory: [
        {
          action: 'scheduled',
          status: initialStatus,
          actorRole: req.user?.role || 'institution',
          note: notes || 'Interview scheduled',
          timestamp: new Date(),
        },
      ],
    });

    await interview.save();
    await interview.populate(INTERVIEW_POPULATE);

    if (!externalLink) {
      // Create Zoom / in-app Zoom meeting room for the interview
      try {
        const zoomMeeting = await createZoomMeetingForInterview(interview);
        if (zoomMeeting) {
          interview.zoomMeetingId = String(zoomMeeting.meetingId || zoomMeeting.id || '');
          interview.zoomJoinUrl = zoomMeeting.joinUrl || `/zoom/${interview._id}`;
          interview.meetingMode = zoomMeeting.mode === 'in-app' ? 'in-app' : 'zoom-external';
          interview.interviewType = 'zoom';
          await interview.save();
        }
      } catch (zoomError) {
        console.error('Failed to create Zoom meeting:', zoomError.message);
      }
      if (!interview.zoomJoinUrl) {
        interview.zoomJoinUrl = `/zoom/${interview._id}`;
        interview.meetingMode = 'in-app';
        await interview.save();
      }
    }

    // Emit socket event for real-time updates/notifications
    const io = global.io;
    if (io) {
      const teacherRoom = interview.teacher?.userId?.toString() || interview.teacher?._id?.toString();
      const instRoom = interview.institution?.userId?.toString() || interview.institution?._id?.toString();
      const payload = {
        ...interview.toObject(),
        interviewId: interview._id,
        teacherId: interview.teacher?._id,
        institutionId: interview.institution?._id,
        scheduledDate: interview.scheduledDate,
        jobId: interview.jobId,
        position: interview.position,
        status: interview.status,
        notes: interview.notes || '',
        zoomJoinUrl: interview.zoomJoinUrl,
        interviewType: interview.interviewType,
      };
      if (teacherRoom) io.to(teacherRoom).emit("interview_scheduled", payload);
      if (interview.teacher?._id) io.to(interview.teacher._id.toString()).emit("interview_scheduled", payload);
      if (instRoom) io.to(instRoom).emit("interview_scheduled", payload);
      if (interview.institution?._id) io.to(interview.institution._id.toString()).emit("interview_scheduled", payload);
    }

    const emailStatus = await notifyTeacherInterviewEmail(interview, 'Interview Scheduled', interview.status);

    res.status(201).json({
      ...interview.toObject(),
      zoomJoinUrl: interview.zoomJoinUrl,
      emailStatus,
    });
  } catch (error) {
    console.error('Error scheduling interview:', error);
    res.status(500).json({ message: error.message });
  }
};

// Helper function to create Zoom meeting for interview
const createZoomMeetingForInterview = async (interview) => {
  try {
    const mockReq = {
      body: {
        topic: `Interview: ${interview.teacher.name || 'Teacher'} - ${interview.institution.institutionName || 'Institution'}`,
        startTime: new Date(interview.scheduledDate).toISOString(),
        duration: 60, // 1 hour default
        interviewId: interview._id,
      }
    };

    let mockRes = { status: () => ({ json: () => {} }) };
    let meetingData = null;

    mockRes.status = (code) => ({
      json: (data) => {
        meetingData = data;
        return data;
      }
    });

    await zoomController.createMeeting(mockReq, mockRes);
    return meetingData?.meeting;
  } catch (error) {
    console.error('Error creating Zoom meeting for interview:', error);
    return null;
  }
};

// Get all interviews for authenticated user (teacher or institution)
exports.getInterviews = async (req, res) => {
  try {
    const userId = req.user.userId;
    const userRole = req.user.role;

    let query = {};

    if (userRole === 'teacher') {
      // Teachers see interviews scheduled for them
      const teacherProfile = await require('../models/TeacherProfile').findOne({ userId });
      if (teacherProfile) {
        query.teacher = teacherProfile._id;
      }
    } else if (userRole === 'institution') {
      // Institutions see interviews they scheduled
      const institutionProfile = await require('../models/InstitutionProfile').findOne({ userId });
      if (institutionProfile) {
        query.institution = institutionProfile._id;
      }
    }

    // Allow filtering by specific teacher/institution if provided in query
    const { teacherId, institutionId } = req.query;
    if (teacherId) query.teacher = teacherId;
    if (institutionId) query.institution = institutionId;

    const interviews = await Interview.find(query)
      .populate(INTERVIEW_POPULATE)
      .sort({ scheduledDate: 1 })
      .exec();

    res.json(interviews);
  } catch (error) {
    console.error('Error fetching interviews:', error);
    res.status(500).json({ message: error.message });
  }
};

// Get interview history for authenticated user (teacher or institution)
exports.getInterviewHistory = async (req, res) => {
  try {
    const userId = req.user.userId;
    const userRole = req.user.role;
    const includeAll = req.query.includeAll === 'true';

    let ownerFilter = null;

    if (userRole === 'teacher') {
      const teacherProfile = await require('../models/TeacherProfile').findOne({ userId });
      if (!teacherProfile) {
        return res.json([]);
      }
      ownerFilter = { teacher: teacherProfile._id };
    } else if (userRole === 'institution') {
      const institutionProfile = await require('../models/InstitutionProfile').findOne({ userId });
      if (!institutionProfile) {
        return res.json([]);
      }
      ownerFilter = { institution: institutionProfile._id };
    } else {
      return res.status(403).json({ message: 'Unauthorized role for interview history' });
    }

    const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000);
    const query = includeAll
      ? ownerFilter
      : {
          ...ownerFilter,
          $or: [
            { deletedAt: { $ne: null } },
            { status: { $in: ['cancelled', 'completed', 'rejected'] } },
            { scheduledDate: { $lt: twoHoursAgo } },
          ],
        };

    const interviews = await Interview.find(query)
      .populate(INTERVIEW_POPULATE)
      .sort({ deletedAt: -1, updatedAt: -1, scheduledDate: -1 })
      .exec();

    res.json(interviews);
  } catch (error) {
    console.error('Error fetching interview history:', error);
    res.status(500).json({ message: error.message });
  }
};

// Get single interview by ID
exports.getInterviewById = async (req, res) => {
  try {
    const interview = await Interview.findById(req.params.id)
      .populate(INTERVIEW_POPULATE);
    
    if (!interview) {
      return res.status(404).json({ message: 'Interview not found' });
    }
    
    res.json(interview);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Update interview by ID
exports.updateInterview = async (req, res) => {
  try {
    const updatePayload = { ...req.body, updatedAt: new Date() };
    delete updatePayload.actionHistory;
    if (req.body?.status === 'completed' && !req.body?.completedAt) {
      updatePayload.completedAt = new Date();
    }

    const interview = await Interview.findByIdAndUpdate(
      req.params.id,
      {
        $set: updatePayload,
        $push: {
          actionHistory: {
            action: 'updated',
            status: req.body?.status || null,
            actorRole: req.user?.role || null,
            note: req.body?.notes || 'Interview details updated',
            timestamp: new Date(),
          },
        },
      },
      { new: true }
    ).populate(INTERVIEW_POPULATE);

    if (!interview) {
      return res.status(404).json({ message: 'Interview not found' });
    }

    // Emit socket event for update notifications
    const io = global.io;
    if (io) {
      if (interview.teacher?._id) io.to(interview.teacher._id.toString()).emit("interviewUpdated", interview);
      if (interview.institution?._id) io.to(interview.institution._id.toString()).emit("interviewUpdated", interview);
    }

    const emailStatus = await notifyTeacherInterviewEmail(interview, 'Interview Updated', interview.status);

    res.json({ ...interview.toObject(), emailStatus });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Cancel (Soft-delete) interview by ID so history is preserved for both teacher and institution
exports.cancelInterview = async (req, res) => {
  try {
    const now = new Date();
    const interview = await Interview.findByIdAndUpdate(
      req.params.id,
      {
        $set: {
          status: 'cancelled',
          deletedAt: now,
          deletedBy: req.user?.role || null,
          updatedAt: now,
        },
        $push: {
          actionHistory: {
            action: 'deleted',
            status: 'cancelled',
            actorRole: req.user?.role || null,
            note: 'Interview removed/cancelled',
            timestamp: now,
          },
        },
      },
      { new: true }
    ).populate(INTERVIEW_POPULATE);

    if (!interview) {
      return res.status(404).json({ message: 'Interview not found' });
    }

    // Emit socket event for cancel notifications
    const io = global.io;
    if (io) {
      const teacherRoom = (interview.teacher?._id || interview.teacher)?.toString();
      const institutionRoom = (interview.institution?._id || interview.institution)?.toString();
      if (teacherRoom) {
        io.to(teacherRoom).emit("interviewCancelled", {
          interviewId: interview._id,
          message: 'Interview has been cancelled'
        });
      }
      if (institutionRoom) {
        io.to(institutionRoom).emit("interviewCancelled", {
          interviewId: interview._id,
          message: 'Interview has been cancelled'
        });
      }
    }

    res.json({ message: 'Interview cancelled', interview });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Update interview status
exports.updateInterviewStatus = async (req, res) => {
  try {
    const { status } = req.body;
    
    if (!['pending', 'scheduled', 'accepted', 'rejected', 'rescheduled', 'completed', 'cancelled'].includes(status)) {
      return res.status(400).json({ message: 'Invalid status' });
    }

    const now = new Date();
    const statusUpdate = { status, updatedAt: now };
    if (status === 'completed') statusUpdate.completedAt = now;
    if (status === 'cancelled') {
      statusUpdate.deletedAt = now;
      statusUpdate.deletedBy = req.user?.role || null;
    }

    const interview = await Interview.findByIdAndUpdate(
      req.params.id,
      {
        $set: statusUpdate,
        $push: {
          actionHistory: {
            action: status,
            status,
            actorRole: req.user?.role || null,
            note: `Status changed to ${status}`,
            timestamp: now,
          },
        },
      },
      { new: true }
    ).populate(INTERVIEW_POPULATE);

    if (!interview) {
      return res.status(404).json({ message: 'Interview not found' });
    }

    // Emit socket event for status update
    const io = global.io;
    if (io) {
      if (interview.teacher?._id) io.to(interview.teacher._id.toString()).emit("interviewStatusUpdated", interview);
      if (interview.institution?._id) io.to(interview.institution._id.toString()).emit("interviewStatusUpdated", interview);
    }

    const emailStatus = await notifyTeacherInterviewEmail(interview, 'Interview Status Updated', status);

    res.json({ ...interview.toObject(), emailStatus });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};