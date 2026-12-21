import mongoose from "mongoose";

const chatSchema = new mongoose.Schema(
    {
        match: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Match",
            required: true,
            index: true
        },

        user: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        },

        text: {
           type: String,
           required: true,
           trim: true,
           maxlength: 500
        },

        moderationStatus: {
            type: String,
            enum: ["pending", "approved", "blocked"],
            default: "pending"
        },

        moderationReason: {
            type: String,
            default: ""
        }
        
    },

    {
            timestamps: true
        }
);

chatSchema.index({
    match: 1,
    createdAt: -1
});

const Chat = mongoose.model("Chat", chatSchema);

export default Chat;