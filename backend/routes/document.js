const express = require('express');
const router = express.Router();
const Document = require('../models/Document');
const User = require('../models/User');
const mongoose = require('mongoose');
const authMiddleware = require('../middleware/authMiddleware');

// Create a new document (POST /api/documents)
router.post('/', authMiddleware, async (req, res) => {
  const { title, contentBlocks } = req.body;
  const userId = req.user._id;
  try {
    const document = new Document({
      title,
      contentBlocks: contentBlocks || [],
      owner: userId,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    await document.save();

    res.status(201).json(document);
  } catch (error) {
    console.log(error);
    res.status(500).json({ message: "Error creating document" });
  }
});

// Get all documents for a user (GET /api/documents/user/:userId)
router.get('/user/:userId', authMiddleware, async (req, res) => {
    // users may only list their own documents
    if (req.params.userId !== req.user._id) {
        return res.status(403).json({ message: "You can only list your own documents." });
    }
    try {
        const { _id: userId, email } = req.user;
        const docs = await Document.find({
            $or: [
                { owner: userId },
                { sharedWith: { $elemMatch: { email, deleted: { $ne: true } } } }
            ]
        }).lean();

        res.status(200).json(docs.map(doc => ({
            ...doc,
            accessType: doc.owner.toString() === userId
                ? 'owner'
                : doc.sharedWith.find(s => s.email === email)?.accessType
        })));
    } catch (error) {
        console.error('Fetch documents error:', error);
        res.status(500).json({ message: "Error fetching documents." });
    }
});

// Get a single document by ID (GET /api/documents/:id)
router.get('/:id', authMiddleware, async (req, res) => {
  const { id } = req.params;
  try {
    const document = await Document.findById(id).lean();
    const accessType = !document ? null
      : document.owner.toString() === req.user._id ? 'owner'
      : document.sharedWith.some(s => s.email === req.user.email && !s.deleted) ? 'edit'
      : document.linkShareEnabled ? 'read'
      : null;
    // same 404 for "missing" and "not yours" so ids can't be probed
    if (!accessType) {
      return res.status(404).json({ message: "Document not found" });
    }
    res.status(200).json({ ...document, accessType });
  } catch (error) {
    console.log(error);
    res.status(500).json({ message: "Error fetching document." });
  }
});

// Turn the public read-only link on or off (owner only)
router.put('/:id/link', authMiddleware, async (req, res) => {
    if (typeof req.body.enabled !== 'boolean') {
        return res.status(400).json({ success: false, message: "enabled must be true or false" });
    }
    try {
        const result = await Document.updateOne(
            { _id: req.params.id, owner: req.user._id },
            { linkShareEnabled: req.body.enabled }
        );
        if (!result.matchedCount) {
            return res.status(404).json({ success: false, message: "Document not found" });
        }
        res.json({ success: true, linkShareEnabled: req.body.enabled });
    } catch (error) {
        console.error('Link share error:', error);
        res.status(500).json({ success: false, message: "Error updating link sharing" });
    }
});

// Update a document
router.put('/:id', authMiddleware, async (req, res) => {
    const { id } = req.params;
    const { title, contentBlocks } = req.body; // <-- add contentBlocks here
    const userId = req.user._id.toString();

    try {
        const document = await Document.findById(id);
        if (!document) {
            return res.status(404).json({ 
                success: false, 
                message: "Document not found" 
            });
        }

        const isOwner = document.owner.toString() === userId;
        if (!isOwner) {
            return res.status(403).json({ 
                success: false, 
                message: "You can't update a document you don't own" 
            });
        }

        if (title !== undefined) document.title = title;
        if (contentBlocks) {
            document.contentBlocks = contentBlocks; // <-- update contentBlocks
        }
        document.updatedAt = new Date();
        await document.save();

        res.status(200).json({
            success: true,
            message: "Document updated successfully",
            document
        });
    } catch (error) {
        console.error('Update error:', error);
        res.status(500).json({ 
            success: false, 
            message: "Error updating document" 
        });
    }
});

// Delete a document
router.delete('/:id', authMiddleware, async (req, res) => {
    console.log('Delete route hit with ID:', req.params.id);
    console.log('User making request:', req.user);

    try {
        // First check if document exists
        const document = await Document.findById(req.params.id);
        
        if (!document) {
            console.log('Document not found:', req.params.id); // Debug log
            return res.status(404).json({
                success: false,
                message: "Document not found"
            });
        }

        // Check ownership
        console.log('Document owner:', document.owner); // Debug log
        console.log('Request user:', req.user._id); // Debug log
        
        const isOwner = document.owner.toString() === req.user._id.toString();
        
        if (!isOwner) {
            console.log('Unauthorized delete attempt'); // Debug log
            return res.status(403).json({
                success: false,
                message: "You don't have permission to delete this document"
            });
        }

        // Perform deletion
        await Document.findByIdAndDelete(req.params.id);
        
        console.log('Document successfully deleted:', req.params.id); // Debug log
        
        return res.status(200).json({
            success: true,
            message: "Document deleted successfully",
            deletedId: req.params.id
        });

    } catch (error) {
        console.error('Error in delete route:', error); // Debug log
        return res.status(500).json({
            success: false,
            message: "Error deleting document",
            error: error.message
        });
    }
});

// CRUD operations for contentBlocks

// Create a contentBlock
router.post('/:id/contentBlocks', authMiddleware, async (req, res) => {
    const { id } = req.params;
    const { type, content } = req.body;
    const userId = req.user._id; // Changed from req.user.id

    try {
        const document = await Document.findById(id);
        if (!document) {
            return res.status(404).json({ message: "Document not found" });
        }

        const isOwner = document.owner.toString() === userId;
        if (!isOwner) {
            return res.status(403).json({ message: "You can't add content blocks to a document you don't own" });
        }

        const newContentBlock = {
            _id: new mongoose.Types.ObjectId().toString(), // schema requires a string _id
            type,
            content
        };

        document.contentBlocks.push(newContentBlock);
        await document.save();

        res.status(201).json({
            message: "Content block created successfully!",
            document
        });
    } catch (error) {
        console.log(error);
        res.status(500).json({ message: "Error creating content block" });
    }
});

// Update a specific contentBlock
router.put('/:documentId/contentBlocks/:contentBlockId', authMiddleware, async (req, res) => {
    const { documentId, contentBlockId } = req.params;
    const { type, content } = req.body;
    const userId = req.user._id; // Changed from req.user.id

    try {
        const document = await Document.findById(documentId);
        if (!document) {
            return res.status(404).json({ message: "Document not found" });
        }

        const isOwner = document.owner.toString() === userId;
        if (!isOwner) {
            return res.status(403).json({ message: "You can't update content blocks in a document you don't own" });
        }

        const contentBlock = document.contentBlocks.id(contentBlockId);
        if (!contentBlock) {
            return res.status(404).json({ message: "Content block not found" });
        }

        contentBlock.type = type || contentBlock.type;
        contentBlock.content = content || contentBlock.content;
        document.updatedAt = new Date();

        await document.save();

        res.status(200).json({
            message: "Content block updated successfully",
            document
        });
    } catch (error) {
        console.log(error);
        res.status(500).json({ message: "Error updating content block" });
    }
});

// Delete a specific contentBlock
router.delete('/:documentId/contentBlocks/:contentBlockId', authMiddleware, async (req, res) => {
    const { documentId, contentBlockId } = req.params;
    const userId = req.user._id; // Changed from req.user.id
    try {
        const document = await Document.findById(documentId);
        if (!document) {
            return res.status(404).json({ message: "Document not found" });
        }

        const isOwner = document.owner.toString() === userId;
        if (!isOwner) {
            return res.status(403).json({ message: "You can't delete content blocks from a document you don't own" });
        }

        const contentBlock = document.contentBlocks.id(contentBlockId);
        if (!contentBlock) {
            return res.status(404).json({ message: "Content block not found" });
        }

        document.contentBlocks.pull(contentBlockId); // subdocument.remove() no longer exists in Mongoose 8
        document.updatedAt = new Date();

        await document.save();

        res.status(200).json({
            message: "Content block deleted successfully",
            document
        });
    } catch (error) {
        console.log(error);
        res.status(500).json({ message: "Error deleting content block" });
    }
});

// Share document with a user (read or edit)
router.post('/:id/share', authMiddleware, async (req, res) => {
  const { id } = req.params;
  const { email, accessType } = req.body;
  if (!email || !accessType) return res.status(400).json({ success: false, message: "Email and accessType required" });

  try {
    const document = await Document.findById(id);
    if (!document) return res.status(404).json({ success: false, message: "Document not found" });

    // Only owner can share
    if (document.owner.toString() !== req.user._id.toString()) {
      return res.status(403).json({ success: false, message: "Only the owner can share this document" });
    }

    // Check if user exists
    if (typeof email !== 'string') return res.status(400).json({ success: false, message: "Invalid email" });
    const sharedUser = await User.findOne({ email: { $in: [email.trim().toLowerCase(), email] } });
    if (!sharedUser) return res.status(404).json({ success: false, message: "User not found" });

    // Update or add sharing
    // always store the account's real email so later access checks match exactly
    const existing = document.sharedWith.find(u => u.email === sharedUser.email);
    if (existing) {
      existing.accessType = accessType;
      existing.deleted = false;
    } else {
      document.sharedWith.push({ email: sharedUser.email, accessType });
    }
    await document.save();

    res.json({ success: true, message: "Document shared", sharedWith: document.sharedWith });
  } catch (err) {
    res.status(500).json({ success: false, message: "Server error" });
  }
});

// Update sharing access
router.put('/:id/share', authMiddleware, async (req, res) => {
  const { id } = req.params;
  const { email, accessType } = req.body;
  if (!email || !accessType) return res.status(400).json({ success: false, message: "Email and accessType required" });

  try {
    const document = await Document.findById(id);
    if (!document) return res.status(404).json({ success: false, message: "Document not found" });

    if (document.owner.toString() !== req.user._id.toString()) {
      return res.status(403).json({ success: false, message: "Only the owner can update sharing" });
    }

    const shared = document.sharedWith.find(u => u.email === email);
    if (!shared) return res.status(404).json({ success: false, message: "User not shared with this document" });

    shared.accessType = accessType;
    await document.save();

    res.json({ success: true, message: "Access updated", sharedWith: document.sharedWith });
  } catch (err) {
    res.status(500).json({ success: false, message: "Server error" });
  }
});

// Remove sharing
router.delete('/:id/share', authMiddleware, async (req, res) => {
  const { id } = req.params;
  const { email } = req.body;
  if (!email) return res.status(400).json({ success: false, message: "Email required" });

  try {
    const document = await Document.findById(id);
    if (!document) return res.status(404).json({ success: false, message: "Document not found" });

    if (document.owner.toString() !== req.user._id.toString()) {
      return res.status(403).json({ success: false, message: "Only the owner can remove sharing" });
    }

    document.sharedWith = document.sharedWith.filter(u => u.email !== email);
    await document.save();

    res.json({ success: true, message: "Access removed", sharedWith: document.sharedWith });
  } catch (err) {
    res.status(500).json({ success: false, message: "Server error" });
  }
});

// Update the content update route
router.put('/:id/content', authMiddleware, async (req, res) => {
  try {
    const document = await Document.findById(req.params.id);
    if (!document) {
      return res.status(404).json({ success: false, message: "Document not found" });
    }

    if (!Array.isArray(req.body.contentBlocks)) {
      return res.status(400).json({ success: false, message: "contentBlocks must be an array" });
    }

    // Check if user has edit access
    const hasEditAccess = 
      document.owner.toString() === req.user._id.toString() || 
      document.sharedWith.some(share => 
        share.email === req.user.email && 
        share.accessType === 'edit' &&
        !share.deleted
      );

    if (!hasEditAccess) {
      return res.status(403).json({ 
        success: false, 
        message: "You don't have permission to edit this document" 
      });
    }

    // Update the content blocks
    document.contentBlocks = req.body.contentBlocks;
    document.updatedAt = Date.now();
    await document.save();

    return res.json({
      success: true,
      message: "Content updated successfully"
    });

  } catch (error) {
    console.error('Content update error:', error);
    return res.status(500).json({
      success: false,
      message: "Failed to update content"
    });
  }
});

// Remove the current user's own shared access
router.put('/:id/removeAccess', authMiddleware, async (req, res) => {
  try {
    const result = await Document.updateOne(
      { _id: req.params.id, 'sharedWith.email': req.user.email },
      { $pull: { sharedWith: { email: req.user.email } } }
    );
    if (!result.matchedCount) {
      return res.status(404).json({ success: false, message: "Share access not found" });
    }
    return res.status(200).json({ success: true, message: "Successfully removed access" });
  } catch (error) {
    console.error('Remove access error:', error);
    return res.status(500).json({ success: false, message: "Server error" });
  }
});

module.exports = router;