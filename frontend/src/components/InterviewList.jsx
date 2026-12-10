import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Calendar, Clock, CheckCircle, XCircle, Video, User, AlertCircle, ExternalLink } from 'lucide-react';

const statusStyles = {
  scheduled: { backgroundColor: '#dbeafe', color: '#1d4ed8', borderColor: '#bfdbfe' },
  pending: { backgroundColor: '#fef3c7', color: '#b45309', borderColor: '#fde68a' },
  completed: { backgroundColor: '#d1fae5', color: '#065f46', borderColor: '#a7f3d0' },
  accepted: { backgroundColor: '#dbeafe', color: '#1d4ed8', borderColor: '#bfdbfe' },
  rejected: { backgroundColor: '#fee2e2', color: '#991b1b', borderColor: '#fecaca' },
  rescheduled: { backgroundColor: '#f3e8ff', color: '#6b21a8', borderColor: '#e9d5ff' },
  cancelled: { backgroundColor: '#fee2e2', color: '#991b1b', borderColor: '#fecaca' }
};

const getStatusIcon = (status) => {
  const iconStyle = { height: '14px', width: '14px' };
  switch (status) {
    case 'scheduled':
    case 'accepted':
      return <CheckCircle style={iconStyle} />;
    case 'pending':
      return <Clock style={iconStyle} />;
    case 'completed':
      return <CheckCircle style={iconStyle} />;
    case 'rejected':
    case 'cancelled':
      return <XCircle style={iconStyle} />;
    case 'rescheduled':
      return <AlertCircle style={iconStyle} />;
    default:
      return null;
  }
};

const InterviewList = ({ interviews, onJoinLiveInterview, onUpdateStatus, viewerRole }) => {
  const [expandedId, setExpandedId] = useState(null);

  const styles = {
    interviewCard: {
      backgroundColor: 'white',
      borderRadius: '12px',
      boxShadow: '0 4px 6px -1px rgba(0, 0, 0, 0.1), 0 2px 4px -1px rgba(0, 0, 0, 0.06)',
      padding: '24px',
      border: '1px solid #f3f4f6',
      marginBottom: '16px',
      transition: 'all 0.3s ease',
    },
    statusBadge: {
      padding: '4px 12px',
      borderRadius: '9999px',
      fontSize: '12px',
      fontWeight: '600',
      border: '1px solid',
      display: 'flex',
      alignItems: 'center',
      gap: '6px',
    },
    institutionName: {
      fontSize: '18px',
      fontWeight: '600',
      color: '#111827',
    },
    infoRow: {
      display: 'flex',
      flexWrap: 'wrap',
      gap: '16px',
      fontSize: '14px',
      color: '#4b5563',
      marginTop: '12px',
    },
    infoItem: {
      display: 'flex',
      alignItems: 'center',
      gap: '8px',
    },
    button: {
      display: 'inline-flex',
      alignItems: 'center',
      gap: '8px',
      padding: '8px 16px',
      borderRadius: '8px',
      fontWeight: '500',
      border: 'none',
      cursor: 'pointer',
      marginRight: '8px',
      marginTop: '12px',
      transition: 'all 0.2s ease',
    },
    primaryButton: {
      backgroundColor: '#1a5490',
      color: 'white',
    },
    secondaryButton: {
      backgroundColor: '#f59e0b',
      color: 'white',
    },
    statusUpdateButton: {
      backgroundColor: '#10b981',
      color: 'white',
      fontSize: '12px',
      padding: '6px 12px',
    },
    rejectButton: {
      backgroundColor: '#ef4444',
      color: 'white',
      fontSize: '12px',
      padding: '6px 12px',
    },
  };

  const formatDate = (date) => {
    return new Date(date).toLocaleString('en-US', {
      weekday: 'short',
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  };

  const isTimeToJoin = (scheduledDate) => {
    const now = new Date();
    const interview = new Date(scheduledDate);
    const timeDiff = interview - now;
    // Live / ready within 1 hour before up to 2 hours after start time
    return timeDiff >= -7200000 && timeDiff <= 3600000;
  };

  const visibleInterviews = (interviews || []).filter(
    (iv) => !iv.deletedAt && iv.status !== 'cancelled'
  );

  if (visibleInterviews.length === 0) {
    return (
      <div style={{
        textAlign: 'center',
        padding: '48px',
        backgroundColor: 'white',
        borderRadius: '12px',
        boxShadow: '0 4px 6px -1px rgba(0,0,0,0.1)'
      }}>
        <Calendar style={{ height: '64px', width: '64px', color: '#d1d5db', margin: '0 auto 16px' }} />
        <h3 style={{ fontSize: '20px', fontWeight: '600', color: '#111827', marginBottom: '8px' }}>No Interviews Yet</h3>
        <p style={{ color: '#4b5563' }}>Your scheduled interviews will appear here</p>
      </div>
    );
  }

  return (
    <>
      {visibleInterviews.map((interview) => {
        const displayTitle =
          viewerRole === 'teacher'
            ? (interview.institution?.institutionName || interview.institution?.name || 'Institution')
            : viewerRole === 'institution'
              ? (interview.teacher?.name || 'Teacher Candidate')
              : (interview.institution?.institutionName || interview.institution?.name || interview.teacher?.name || 'Interview Session');
        const isActiveStatus = ['scheduled', 'accepted', 'pending', 'rescheduled'].includes(interview.status);
        const hasExternalUrl =
          typeof interview.zoomJoinUrl === 'string' && /^https?:\/\//i.test(interview.zoomJoinUrl);

        return (
        <div
          key={interview._id}
          style={styles.interviewCard}
          onMouseEnter={(e) => e.currentTarget.style.boxShadow = '0 10px 15px -3px rgba(0, 0, 0, 0.15)'}
          onMouseLeave={(e) => e.currentTarget.style.boxShadow = '0 4px 6px -1px rgba(0, 0, 0, 0.1)'}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap', marginBottom: '12px', justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
              <span style={{ ...styles.statusBadge, ...(statusStyles[interview.status] || statusStyles.scheduled) }}>
                {getStatusIcon(interview.status)}
                {(interview.status || 'scheduled').toUpperCase()}
              </span>
              {isActiveStatus && isTimeToJoin(interview.scheduledDate) && (
                <span style={{
                  backgroundColor: '#dc2626',
                  color: '#ffffff',
                  padding: '4px 10px',
                  borderRadius: '9999px',
                  fontSize: '12px',
                  fontWeight: '700'
                }}>
                  ● LIVE / READY TO JOIN
                </span>
              )}
              {interview.zoomMeetingId && (
                <span style={{ fontSize: '12px', color: '#64748b', fontWeight: '500' }}>
                  Meeting ID: {interview.zoomMeetingId}
                </span>
              )}
            </div>
            <button
              onClick={() => setExpandedId(expandedId === interview._id ? null : interview._id)}
              style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: '18px' }}
              title="Toggle details"
            >
              {expandedId === interview._id ? '−' : '+'}
            </button>
          </div>

          <h3 style={styles.institutionName}>
            {displayTitle}
          </h3>

          {interview.position && (
            <p style={{ color: '#374151', fontWeight: '500', marginBottom: '12px', fontSize: '15px' }}>
              {interview.position}
            </p>
          )}

          <div style={styles.infoRow}>
            <div style={styles.infoItem}>
              <Calendar style={{ height: '16px', width: '16px', color: '#f59e0b' }} />
              <span>{formatDate(interview.scheduledDate)}</span>
            </div>
            {interview.interviewerName && (
              <div style={styles.infoItem}>
                <User style={{ height: '16px', width: '16px', color: '#f59e0b' }} />
                <span>{interview.interviewerName}</span>
              </div>
            )}
          </div>

          {/* Always-visible Zoom Meeting Bar */}
          {isActiveStatus && (
            <div
              style={{
                marginTop: '14px',
                padding: '12px 14px',
                backgroundColor: '#eff6ff',
                border: '1px solid #bfdbfe',
                borderRadius: '10px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: '10px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#1e3a8a', fontSize: '14px', fontWeight: '600' }}>
                <Video style={{ height: '18px', width: '18px', color: '#2563eb' }} />
                <span>Zoom Interview Room Ready</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <Link
                  to={`/zoom/${interview._id}`}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '8px 16px',
                    borderRadius: '8px',
                    backgroundColor: '#2563eb',
                    color: 'white',
                    fontWeight: '600',
                    fontSize: '13px',
                    textDecoration: 'none',
                  }}
                >
                  <Video style={{ height: '15px', width: '15px' }} />
                  Join Zoom Meeting
                </Link>
                {hasExternalUrl && (
                  <a
                    href={interview.zoomJoinUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '8px 14px',
                      borderRadius: '8px',
                      backgroundColor: 'white',
                      color: '#1e40af',
                      border: '1px solid #93c5fd',
                      fontWeight: '600',
                      fontSize: '13px',
                      textDecoration: 'none',
                    }}
                  >
                    <ExternalLink style={{ height: '14px', width: '14px' }} />
                    External Link
                  </a>
                )}
                {interview.liveInterviewRoom && onJoinLiveInterview && (
                  <button
                    type="button"
                    onClick={() => onJoinLiveInterview(interview.liveInterviewRoom)}
                    style={{ ...styles.button, ...styles.secondaryButton, marginTop: 0, marginRight: 0, fontSize: '13px' }}
                  >
                    <Video style={{ height: '15px', width: '15px' }} />
                    Live Room
                  </button>
                )}
              </div>
            </div>
          )}

          {interview.status === 'pending' && onUpdateStatus && (
            <div style={{ marginTop: '10px', display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => onUpdateStatus(interview._id, 'accepted')}
                style={{ ...styles.button, ...styles.statusUpdateButton, marginTop: 0 }}
              >
                ✓ Accept Interview
              </button>
              <button
                type="button"
                onClick={() => onUpdateStatus(interview._id, 'rejected')}
                style={{ ...styles.button, ...styles.rejectButton, marginTop: 0 }}
              >
                ✕ Decline
              </button>
            </div>
          )}

          {expandedId === interview._id && (
            <div style={{ marginTop: '16px', borderTop: '1px solid #e5e7eb', paddingTop: '16px' }}>
              {interview.notes && (
                <p style={{ color: '#4b5563', fontSize: '14px', marginBottom: '12px' }}>
                  <strong>Notes:</strong> {interview.notes}
                </p>
              )}

              {interview.status === 'pending' && (
                <div style={{
                  backgroundColor: '#fef3c7',
                  color: '#92400e',
                  padding: '12px',
                  borderRadius: '8px',
                  fontSize: '14px',
                  fontWeight: '500',
                  marginBottom: '12px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px'
                }}>
                  <Clock style={{ height: '16px', width: '16px' }} />
                  <span>Waiting for confirmation — you can still enter the Zoom meeting room anytime</span>
                </div>
              )}

              {interview.status === 'completed' && interview.feedback && (
                <div style={{
                  backgroundColor: '#f0fdf4',
                  color: '#166534',
                  padding: '12px',
                  borderRadius: '8px',
                  fontSize: '14px',
                  marginTop: '12px'
                }}>
                  <strong>Feedback:</strong> {interview.feedback}
                </div>
              )}
            </div>
          )}
        </div>
        );
      })}
    </>
  );
};

export default InterviewList;