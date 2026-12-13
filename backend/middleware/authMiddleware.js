const jwt = require('jsonwebtoken');
const User = require('../models/User');

const authMiddleware = async (req, res, next) => {
    const authHeader = req.header('Authorization');
    const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) {
        return res.status(401).json({ success: false, message: "No valid bearer token" });
    }

    let decoded;
    try {
        decoded = jwt.verify(token, process.env.JWT_SECRET);
    } catch (jwtError) {
        return res.status(401).json({
            success: false,
            message: "Invalid token",
            error: process.env.NODE_ENV === 'development' ? jwtError.message : undefined
        });
    }

    try {
        const user = await User.findById(decoded.id).select('email').lean();
        if (!user) {
            return res.status(401).json({ success: false, message: "User not found" });
        }
        req.user = { _id: user._id.toString(), id: user._id.toString(), email: user.email };
        next();
    } catch (error) {
        console.error('[Auth] Middleware error:', error);
        res.status(500).json({
            success: false,
            message: "Server error",
            error: process.env.NODE_ENV === 'development' ? error.message : undefined
        });
    }
};

module.exports = authMiddleware;
