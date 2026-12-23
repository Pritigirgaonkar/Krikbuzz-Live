import mongoose from "mongoose";

const predictionSchema = new mongoose.Schema(
    {
        match:{
          type: mongoose.Schema.Types.ObjectId,
          ref: "Match",
          required: true,
          index: true
        },

        user: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
            index: true
        },

        innings: {
            type: Number,
            required: true,
            min: 1, 
            max: 4,
            validate: {
                validator: Number.isSafeInteger,
                message: "Innings must be an integer."
            }
        },
        
        demoCycle: Number,
        over: {
            type: Number,
            required: true,
            min: 0,
            validate: {
                validator: Number.isSafeInteger,
                message: "Over must be an integer."
            }
        },

        bucket: {
            type: String,
            required: true,
            enum: ["0-5", "6-10", "11+"]
        },

        points: {
            type: Number,
            default: 0,
            min: 0
        },

        isScored: {
            type: Boolean,
            default: false
        },

        settlementStatus: {
            type: String,
            enum: ["pending", "settled", "cancelled"]
        },

        actualRuns: {
            type: Number,
            min: 0,
            validate: {
                validator: Number.isSafeInteger,
                message: "Actual runs must be an integer."
            }
        },

        actualBucket: {
            type: String,
            enum: ["0-5", "6-10", "11+"]
        },

        settledAt: {
            type: Date
        }

    },

    {
        timestamps: true
    }

);

// One prediction per user per innings per over.
predictionSchema.index(
  { match: 1, user: 1, innings: 1, over: 1 },
  { unique: true }
);

const Prediction = mongoose.model(
  "Prediction",
  predictionSchema
);

export default Prediction;
