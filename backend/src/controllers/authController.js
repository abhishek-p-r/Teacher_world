const User = require("../models/User");
const OtpToken = require("../models/OtpToken");
const TeacherProfile = require("../models/TeacherProfile");
const InstitutionProfile = require("../models/InstitutionProfile");
const { sendOTP, sendOTPViaGmail } = require("../config/mailer");
const { logActivity } = require("../lib/activityLogger");
const { generateAccessToken, generateRefreshToken } = require("../config/jwt");
const { OAuth2Client } = require("google-auth-library");
const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const axios = require("axios");
const client = new OAuth2Client(process.env.GOOGLE_CLIENT_ID || '');

const normalizeEmailAddress = (email) => String(email || "").trim().toLowerCase();

const ensureInstitutionProfileAndBuildUserPayload = async (user, institutionNameFallback) => {
  const userPayload = {
    id: user._id,
    _id: user._id,
    email: user.email,
    name: user.name,
    role: user.role,
    verified: Boolean(user.verified),
  };

  if (user.role === "institution") {
    try {
      let profile = await InstitutionProfile.findOne({ userId: user._id });
      if (!profile) {
        profile = await InstitutionProfile.create({
          userId: user._id,
          institutionName: (institutionNameFallback || user.name || "Institution").trim(),
        });
      }
      userPayload.institutionId = profile._id.toString();
    } catch (err) {
      console.warn("[AUTH] Could not ensure institution profile:", err.message);
    }
  }

  return userPayload;
};

// Generate a cryptographically secure, high-entropy 6-digit OTP
const generateOTP = () => {
  return crypto.randomInt(100000, 1000000).toString();
};

// Generate an OTP guaranteed to be distinct and different from any previous active OTP for this email
const generateDistinctOTP = async (email, purpose = "registration") => {
  let newOtp = generateOTP();
  if (!email) return newOtp;

  try {
    const normalizedEmail = String(email).trim().toLowerCase();
    const existingTokens = await OtpToken.find({
      email: normalizedEmail,
      purpose,
      used: false,
    }).sort({ createdAt: -1 }).limit(3);

    let isDuplicate = true;
    let attempts = 0;
    while (isDuplicate && attempts < 5) {
      isDuplicate = false;
      for (const token of existingTokens) {
        if (token.otpHash && await bcrypt.compare(newOtp, token.otpHash)) {
          isDuplicate = true;
          newOtp = generateOTP();
          break;
        }
      }
      attempts++;
    }
  } catch (err) {
    console.warn("[AUTH-OTP] Could not check existing OTP hashes:", err.message);
  }

  return newOtp;
};

/**
 * Mandatory Password Requirements:
 * - At least 8 characters
 * - Must contain letters (names / alphabet: a-z or A-Z)
 * - Must contain numbers (0-9)
 * - Must contain symbols / special characters (!@#$%^&*...)
 */
const validatePassword = (password) => {
  if (!password || typeof password !== 'string') {
    return { valid: false, message: "Password is required." };
  }
  if (password.length < 8) {
    return { valid: false, message: "Password must be at least 8 characters long." };
  }
  const hasLetter = /[a-zA-Z]/.test(password);
  const hasNumber = /[0-9]/.test(password);
  const hasSymbol = /[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?~`]/.test(password);

  if (!hasLetter) {
    return { valid: false, message: "Password must contain at least one letter." };
  }
  if (!hasNumber) {
    return { valid: false, message: "Password must contain at least one number." };
  }
  if (!hasSymbol) {
    return { valid: false, message: "Password must contain at least one special symbol (!@#$%^&*)." };
  }
  return { valid: true };
};

/**
 * Create a distinct hashed registration OTP, send it via configured email providers,
 * emit socket status, and build a consistent API response.
 */
const issueAndSendRegistrationOtp = async ({ normalizedEmail, label, statusCode = 201, successMessage }) => {
  const otp = await generateDistinctOTP(normalizedEmail, "registration");
  await OtpToken.createHashedOTP(normalizedEmail, otp, "registration");
  console.log(`[${label}] 🔐 Fresh distinct OTP generated for ${normalizedEmail}: [${otp}]`);

  const mailResult = await sendOTP(normalizedEmail, otp);
  const emailSent = Boolean(mailResult && mailResult.success);

  if (!emailSent) {
    console.error(`[${label}] Email delivery failed for ${normalizedEmail}:`, mailResult?.error || mailResult?.reason || "Unknown error");
  }

  if (global && global.io) {
    try {
      global.io.emit("otp_sent", {
        email: normalizedEmail,
        success: emailSent,
        provider: mailResult?.provider || null,
        context: "registration",
      });
    } catch (e) {}
  }

  if (emailSent) {
    return {
      httpStatus: statusCode,
      body: {
        success: true,
        emailSent: true,
        deliveryProvider: mailResult.provider,
        message: successMessage,
        email: normalizedEmail,
      },
    };
  }

  const allowFallback = process.env.ALLOW_OTP_FALLBACK === "true" || process.env.NODE_ENV !== "production";
  if (allowFallback) {
    return {
      httpStatus: statusCode,
      body: {
        success: true,
        emailSent: false,
        emailError: mailResult?.error || "Email delivery failed",
        message: `Email delivery failed (${mailResult?.error || "no working email provider"}). Development verification code: ${otp}`,
        email: normalizedEmail,
        debugOtp: otp,
      },
    };
  }

  return {
    httpStatus: 502,
    body: {
      success: false,
      otpPending: true,
      emailSent: false,
      emailError: mailResult?.error || "Email delivery failed",
      message: "Account created, but we could not send the verification OTP email. Please check email server configuration or click Resend OTP.",
      email: normalizedEmail,
    },
  };
};

// Register new teacher
exports.registerTeacher = async (req, res) => {
  try {
    const email = req.body.email;
    const password = req.body.password;
    const name = (req.body.name || req.body.fullName || "").trim();
    if (!email || !password || !name) {
      return res.status(400).json({ success: false, message: "Missing required fields: name, email, and password are required." });
    }

    const pwdCheck = validatePassword(password);
    if (!pwdCheck.valid) {
      return res.status(400).json({ success: false, message: pwdCheck.message });
    }

    const normalizedEmail = normalizeEmailAddress(email);
    const existingUser = await User.findOne({ email: normalizedEmail });

    if (existingUser && existingUser.verified) {
      return res.status(409).json({ success: false, message: "Email already registered. Please login instead." });
    }

    const isRateLimited = await OtpToken.checkRateLimit(normalizedEmail);
    if (isRateLimited) {
      return res.status(429).json({
        success: false,
        message: "Too many OTP requests. Please wait a while before requesting again."
      });
    }

    let user;
    if (existingUser) {
      // If user registered earlier but didn't complete OTP verification, allow updating credentials
      existingUser.name = name;
      existingUser.password = password;
      existingUser.role = "teacher";
      await existingUser.save();
      user = existingUser;
    } else {
      user = new User({
        email: normalizedEmail,
        password,
        name,
        role: "teacher",
        verified: false,
      });
      await user.save();
    }

    await TeacherProfile.findOneAndUpdate(
      { userId: user._id },
      { userId: user._id },
      { upsert: true, new: true }
    );

    logActivity({ userId: user._id, action: "register.teacher", req });

    const outcome = await issueAndSendRegistrationOtp({
      normalizedEmail,
      label: "REGISTER-TEACHER",
      statusCode: 201,
      successMessage: "Teacher registered successfully! A fresh 6-digit verification code has been sent to your email. Please check your inbox and spam folder.",
    });

    return res.status(outcome.httpStatus).json(outcome.body);
  } catch (err) {
    console.error("registerTeacher error:", err);
    return res.status(500).json({ success: false, message: "Registration failed", error: err.message });
  }
};

// Register new institution
exports.registerInstitution = async (req, res) => {
  try {
    const email = req.body.email;
    const password = req.body.password;
    const institutionName = (req.body.institutionName || req.body.name || "").trim();
    const contactName = (req.body.name || req.body.institutionName || "").trim();

    if (!email || !password || !institutionName) {
      return res.status(400).json({ success: false, message: "Missing required fields: institution name, email, and password are required." });
    }

    const pwdCheck = validatePassword(password);
    if (!pwdCheck.valid) {
      return res.status(400).json({ success: false, message: pwdCheck.message });
    }

    const normalizedEmail = normalizeEmailAddress(email);
    const existingUser = await User.findOne({ email: normalizedEmail });

    if (existingUser && existingUser.verified) {
      return res.status(409).json({ success: false, message: "Email already registered. Please login instead." });
    }

    const isRateLimited = await OtpToken.checkRateLimit(normalizedEmail);
    if (isRateLimited) {
      return res.status(429).json({
        success: false,
        message: "Too many OTP requests. Please wait a while before requesting again."
      });
    }

    let user;
    if (existingUser) {
      existingUser.name = contactName || institutionName;
      existingUser.password = password;
      existingUser.role = "institution";
      await existingUser.save();
      user = existingUser;
    } else {
      user = new User({
        email: normalizedEmail,
        password,
        name: contactName || institutionName,
        role: "institution",
        verified: false,
      });
      await user.save();
    }

    await InstitutionProfile.findOneAndUpdate(
      { userId: user._id },
      { userId: user._id, institutionName },
      { upsert: true, new: true }
    );

    logActivity({ userId: user._id, action: "register.institution", req });

    const outcome = await issueAndSendRegistrationOtp({
      normalizedEmail,
      label: "REGISTER-INSTITUTION",
      statusCode: 201,
      successMessage: "Institution registered successfully! A fresh 6-digit verification code has been sent to your email. Please check your inbox and spam folder.",
    });

    return res.status(outcome.httpStatus).json(outcome.body);
  } catch (err) {
    console.error("registerInstitution error:", err);
    return res.status(500).json({ success: false, message: "Registration failed", error: err.message });
  }
};

// Verify OTP
exports.verifyOTP = async (req, res) => {
  try {
    const { email, otp } = req.body;
    if (!email || !otp) {
      return res.status(400).json({ success: false, message: "Email and 6-digit verification code are required." });
    }

    const normalizedEmail = String(email).toLowerCase().trim();
    const cleanOtp = String(otp).trim();

    if (!/^\d{6}$/.test(cleanOtp)) {
      return res.status(400).json({ success: false, message: "Please enter a valid 6-digit numeric verification code." });
    }

    // Check if user exists
    const user = await User.findOne({ email: normalizedEmail });
    if (!user) {
      return res.status(404).json({ success: false, message: "No registered account found with this email. Please register first." });
    }

    // If user is already verified, instruct to login
    if (user.verified) {
      return res.status(400).json({
        success: false,
        message: "Your account is already verified. Please go to the login page to sign in."
      });
    }

    // Find all active, unexpired tokens for this email and registration purpose (valid within 15 minutes)
    const activeTokens = await OtpToken.find({
      email: normalizedEmail,
      used: false,
      purpose: "registration",
      expiresAt: { $gt: new Date() }
    }).sort({ createdAt: -1 });

    if (!activeTokens || activeTokens.length === 0) {
      return res.status(400).json({
        success: false,
        message: "No active verification code found or your code has expired. Please click 'Resend OTP' to receive a new code."
      });
    }

    if (activeTokens.every((t) => t.attempts >= 5)) {
      return res.status(400).json({
        success: false,
        message: "Maximum verification attempts exceeded. Please click 'Resend OTP' to receive a new code."
      });
    }

    let matchedToken = null;
    for (const token of activeTokens) {
      if (token.attempts >= 5) continue;
      const isMatch = await bcrypt.compare(cleanOtp, token.otpHash);
      if (isMatch) {
        matchedToken = token;
        break;
      } else {
        token.attempts += 1;
        await token.save();
      }
    }

    if (!matchedToken) {
      return res.status(400).json({
        success: false,
        message: "Invalid verification code. Please check your email and try again."
      });
    }

    // Mark matched token as used and verify user
    matchedToken.used = true;
    await matchedToken.save();
    await User.updateOne({ _id: user._id }, { verified: true });
    user.verified = true;
    await OtpToken.updateMany({ email: normalizedEmail, purpose: "registration" }, { used: true });
    logActivity({ userId: user._id, email: normalizedEmail, action: "verify.otp", req });

    const accessToken = generateAccessToken(user._id, user.role);
    const refreshToken = generateRefreshToken(user._id);
    const userPayload = await ensureInstitutionProfileAndBuildUserPayload(user, req.body?.institutionName);

    return res.status(200).json({
      success: true,
      message: "Email verified successfully! Welcome to TeacherWorld.",
      accessToken,
      refreshToken,
      verified: true,
      user: userPayload,
    });
  } catch (err) {
    console.error("verifyOTP error:", err);
    return res.status(500).json({ success: false, message: "OTP verification failed", error: err.message });
  }
};

// Resend OTP to the registered email
exports.resendOTP = async (req, res) => {
  try {
    const { email } = req.body;
    if (!email) {
      return res.status(400).json({ success: false, message: "Email is required to resend OTP" });
    }

    const normalizedEmail = String(email).trim().toLowerCase();
    const user = await User.findOne({ email: normalizedEmail });
    if (!user) {
      return res.status(404).json({ success: false, message: "No registration found with this email" });
    }

    if (user.verified) {
      return res.status(400).json({ success: false, message: "This account is already verified. Please login directly." });
    }

    const isRateLimited = await OtpToken.checkRateLimit(normalizedEmail);
    if (isRateLimited) {
      return res.status(429).json({
        success: false,
        message: "Too many requests. Please wait a couple minutes before requesting another OTP."
      });
    }

    const outcome = await issueAndSendRegistrationOtp({
      normalizedEmail,
      label: "RESEND-OTP",
      statusCode: 200,
      successMessage: `A fresh 6-digit verification code has been sent to ${normalizedEmail}! Please check your inbox and spam folder.`,
    });

    return res.status(outcome.httpStatus).json(outcome.body);
  } catch (err) {
    console.error("resendOTP error:", err);
    return res.status(500).json({ success: false, message: "Failed to resend OTP", error: err.message });
  }
};

// Refresh access token using a valid refresh token
exports.refreshToken = async (req, res) => {
  try {
    const { refreshToken } = req.body || {}
    const tokenFromHeader = req.headers['authorization'] ? String(req.headers['authorization']).split(/\s+/).pop() : null
    const token = refreshToken || tokenFromHeader || req.cookies && req.cookies.refreshToken

    if (!token) return res.status(400).json({ message: 'Refresh token required' })

    const decoded = require('../config/jwt').verifyRefreshToken(token)
    if (!decoded || !decoded.userId) return res.status(403).json({ message: 'Invalid or expired refresh token' })

    const User = require('../models/User')
    const user = await User.findById(decoded.userId)
    if (!user) return res.status(404).json({ message: 'User not found' })

    const accessToken = generateAccessToken(user._id, user.role)
    const newRefreshToken = generateRefreshToken(user._id)
    const userPayload = await ensureInstitutionProfileAndBuildUserPayload(user)

    res.json({ accessToken, refreshToken: newRefreshToken, user: userPayload })
  } catch (err) {
    console.error('refreshToken error:', err)
    res.status(500).json({ message: 'Failed to refresh token', error: err.message })
  }
}

// User login
exports.login = async (req, res) => {
  try {
    const { email, password, role } = req.body;
    if (!email || !password) {
      return res.status(400).json({ message: "Email and password required" });
    }

    const normalizedEmail = normalizeEmailAddress(email);
    const user = await User.findOne({ email: normalizedEmail }).select("+password");
    if (!user) {
      return res.status(401).json({ message: "Invalid credentials" });
    }

    if (role && user.role && user.role !== "admin" && user.role !== role) {
      const expectedPortal = user.role === "institution" ? "Institution" : "Teacher";
      return res.status(403).json({
        message: `This account is registered as a ${expectedPortal}. Please use the ${expectedPortal} Login page.`,
        actualRole: user.role,
      });
    }

    if (!user.password) {
      // Password not set (e.g. Google Sign-In account)
      return res.status(401).json({
        message: "This account uses Google Sign-In. Please sign in with Google or use Forgot Password to set a password.",
      });
    }
    
    const isMatch = await user.comparePassword(password);
    if (!isMatch) {
      return res.status(401).json({ message: "Invalid credentials" });
    }
    
    if (!user.verified) {
      return res.status(403).json({
        message: "Account not verified. Please verify your email with the OTP.",
        requiresVerification: true,
        email: user.email,
      });
    }
    
    const accessToken = generateAccessToken(user._id, user.role);
    const refreshToken = generateRefreshToken(user._id);
    const userPayload = await ensureInstitutionProfileAndBuildUserPayload(user);
    logActivity({ userId: user._id, email, action: "login", req });
    res.json({ accessToken, refreshToken, user: userPayload });
  } catch (err) {
    console.error("login error:", err);
    res.status(500).json({ message: "Login failed", error: err.message });
  }
};

// Forgot password
exports.forgotPassword = async (req, res) => {
  try {
    const { email } = req.body;
    if (!email) return res.status(400).json({ message: "Email required" });

    const normalizedEmail = normalizeEmailAddress(email);
    const user = await User.findOne({ email: normalizedEmail });
    if (!user) return res.status(404).json({ message: "User not found" });

    // Check rate limiting
    const isRateLimited = await OtpToken.checkRateLimit(normalizedEmail);
    if (isRateLimited) {
      return res.status(429).json({
        message: "Too many password reset requests. Please try again in an hour."
      });
    }

    const otp = generateOTP();
    await OtpToken.createHashedOTP(normalizedEmail, otp, "password-reset");
    const mailResult = await sendOTPViaGmail(normalizedEmail, otp);
    logActivity({ userId: user._id, email: normalizedEmail, action: "forgot.password", req });

    if (!mailResult || !mailResult.success) {
      console.error("[FORGOT-PASSWORD] Email delivery failed for", normalizedEmail, mailResult?.error);
      const allowFallback = process.env.ALLOW_OTP_FALLBACK === "true" || process.env.NODE_ENV !== "production";
      if (allowFallback) {
        return res.json({
          success: true,
          emailSent: false,
          emailError: mailResult?.error || "Email delivery failed",
          message: `Email delivery failed (${mailResult?.error || "no working email provider"}). Development reset code: ${otp}`,
          debugOtp: otp,
        });
      }
      return res.status(502).json({
        success: false,
        emailSent: false,
        message: "Could not send password reset OTP email. Please verify email configuration and try again.",
        emailError: mailResult?.error || "Email delivery failed",
      });
    }
    res.json({ success: true, emailSent: true, message: "Password reset OTP sent to your email" });
  } catch (err) {
    console.error("forgotPassword error:", err);
    res.status(500).json({ message: "Failed to send password reset OTP", error: err.message });
  }
};

// Reset password
exports.resetPassword = async (req, res) => {
  try {
    const { email, otp, newPassword } = req.body;
    if (!email || !otp || !newPassword) {
      return res.status(400).json({ message: "Email, OTP, and new password required" });
    }

    const pwdCheck = validatePassword(newPassword);
    if (!pwdCheck.valid) {
      return res.status(400).json({ message: pwdCheck.message });
    }

    // Find the active OTP token for password reset
    const otpToken = await OtpToken.findOne({
      email: email.toLowerCase().trim(),
      used: false,
      purpose: "password-reset"
    }).sort({ createdAt: -1 }); // Get the most recent one

    if (!otpToken) {
      return res.status(400).json({ message: "No valid OTP found. Please request a new one." });
    }

    // Verify the OTP using the secure method
    try {
      await otpToken.verifyOTP(otp);
    } catch (verifyError) {
      return res.status(400).json({ message: verifyError.message });
    }

    const normalizedEmail = normalizeEmailAddress(email);
    const user = await User.findOne({ email: normalizedEmail });
    if (!user) return res.status(404).json({ message: "User not found" });

    user.password = newPassword;
    user.verified = true;
    await user.save();
    logActivity({ userId: user._id, email: normalizedEmail, action: "reset.password", req });
    res.json({ message: "Password reset successful", role: user.role });
  } catch (err) {
    console.error("resetPassword error:", err);
    res.status(500).json({ message: "Password reset failed", error: err.message });
  }
};

// Forgot username
exports.forgotUsername = async (req, res) => {
  try {
    const { email } = req.body;
    if (!email) return res.status(400).json({ message: "Email required" });

    const normalizedEmail = normalizeEmailAddress(email);
    const user = await User.findOne({ email: normalizedEmail });
    if (!user) return res.status(404).json({ message: "User not found" });

    // Here we assume username is same as email or implement logic as needed
    logActivity({ userId: user._id, email: normalizedEmail, action: "forgot.username", req });
    res.json({
      message: `Your username is ${user.email}`,
      username: user.email,
      name: user.name,
      role: user.role,
    });
  } catch (err) {
    console.error("forgotUsername error:", err);
    res.status(500).json({ message: "Failed to retrieve username", error: err.message });
  }
};

// Verify username recovery
exports.verifyUsernameRecovery = async (req, res) => {
  try {
    // Implement verification logic if applicable
    res.json({ message: "Username recovery verified" });
  } catch (err) {
    console.error("verifyUsernameRecovery error:", err);
    res.status(500).json({ message: "Username recovery verification failed", error: err.message });
  }
};

exports.googleCallback = async (req, res) => {
  try {
    const { token, role = "teacher" } = req.body;

    if (!token) {
      return res.status(400).json({ message: "Google token is required" });
    }

    let payload = null;

    // 1. Try verifying as Google ID Token via google-auth-library
    try {
      const verifyOptions = { idToken: token };
      if (process.env.GOOGLE_CLIENT_ID) {
        verifyOptions.audience = process.env.GOOGLE_CLIENT_ID;
      }
      const ticket = await client.verifyIdToken(verifyOptions);
      payload = ticket.getPayload();
    } catch (verifyErr) {
      console.warn("[GOOGLE CALLBACK] verifyIdToken failed, trying tokeninfo/userinfo:", verifyErr.message);
      // 2. Fallback: verify ID token via Google tokeninfo or OAuth2 access token via userinfo
      const isJwt = String(token).split(".").length === 3;
      if (isJwt) {
        const infoRes = await axios.get(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(token)}`, { timeout: 8000 });
        payload = infoRes.data;
        if (process.env.GOOGLE_CLIENT_ID && payload?.aud && payload.aud !== process.env.GOOGLE_CLIENT_ID) {
          return res.status(401).json({ message: "Google token audience mismatch" });
        }
      } else {
        const userInfoRes = await axios.get("https://www.googleapis.com/oauth2/v3/userinfo", {
          headers: { Authorization: `Bearer ${token}` },
          timeout: 8000,
        });
        payload = userInfoRes.data;
      }
    }

    const normalizedEmail = normalizeEmailAddress(payload?.email);
    const name = payload?.name || payload?.given_name || (normalizedEmail ? normalizedEmail.split("@")[0] : "");
    const googleSub = payload?.sub || payload?.user_id;

    if (!normalizedEmail) {
      return res.status(400).json({ message: "Invalid Google token payload: email missing" });
    }

    let user = await User.findOne({ email: normalizedEmail });

    if (!user) {
      const assignedRole = role === "institution" ? "institution" : "teacher";
      user = new User({
        email: normalizedEmail,
        name,
        role: assignedRole,
        googleId: googleSub || undefined,
        verified: true,
        password: null,
      });
      await user.save();

      if (assignedRole === "teacher") {
        await TeacherProfile.create({ userId: user._id, name, email: normalizedEmail });
      } else {
        await InstitutionProfile.create({ userId: user._id, institutionName: name });
      }
    } else {
      let dirty = false;
      if (!user.verified) {
        user.verified = true;
        dirty = true;
      }
      if (googleSub && !user.googleId) {
        user.googleId = googleSub;
        dirty = true;
      }
      if (dirty) {
        await user.save();
      }
    }

    const accessToken = generateAccessToken(user._id, user.role);
    const refreshToken = generateRefreshToken(user._id);
    const userPayload = await ensureInstitutionProfileAndBuildUserPayload(user, name);
    logActivity({ userId: user._id, email: normalizedEmail, action: "google.login", req });

    res.json({
      message: "Login successful",
      accessToken,
      refreshToken,
      user: userPayload,
    });
  } catch (error) {
    console.error("[GOOGLE CALLBACK] Error:", error);
    res.status(500).json({ message: "Google login failed", error: error.message });
  }
};

exports.deleteAccount = async (req, res) => {
  try {
    const userId = req.user.userId;
    const user = await User.findById(userId);
    if (!user) {
      return res.status(404).json({ message: "Account not found" });
    }

    if (user.role === "institution") {
      return require("./profileController").deleteInstitutionProfile(req, res);
    }

    // Teacher / generic account cleanup
    const Application = require("../models/Application");
    const Interview = require("../models/Interview");
    const teacherProfile = await TeacherProfile.findOne({ userId });
    const teacherIds = [userId];
    if (teacherProfile?._id) teacherIds.push(teacherProfile._id);

    await Promise.all([
      Application.deleteMany({ teacherId: { $in: teacherIds } }),
      Interview.deleteMany({ teacher: { $in: teacherIds } }),
      teacherProfile?._id ? TeacherProfile.deleteOne({ _id: teacherProfile._id }) : Promise.resolve(),
      OtpToken.deleteMany({ email: user.email }),
      User.deleteOne({ _id: userId }),
    ]);

    res.json({ success: true, message: "Account deleted successfully" });
  } catch (err) {
    console.error("deleteAccount error:", err);
    res.status(500).json({ message: "Failed to delete account", error: err.message });
  }
};
