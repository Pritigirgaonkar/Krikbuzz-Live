import mongoose from "mongoose";

const ballSchema = new mongoose.Schema(
    {
        match: {
          type: mongoose.Schema.Types.ObjectId,
          ref: "Match",
          required: true,
          index: true

        },

        seq: {
          type: Number,
          required: true,
          min: 1  
        },

        providerBallId: {
          type: Number,
          min: 1
        },

        innings: {
          type: Number,
          required: true,
          min: 1,
          max: 4  
        },

        over: {
          type: Number,
          required: true,
          min: 0  
        },

        ballInOver: {
          type: String,
          min: 1,
          required: true
        },

        bowler: {
          type: String,
          trim: true  
        },
        
        runs: {
          type: Number,
          default: 0,
          min: 0   
        },

        batter: {
          type: String,
          trim: true
        },

        batterRuns: {
            type: Number,
            default: 0,
            min: 0
        },

        extras: {
            type: Number,
            default: 0,
            min: 0
        },

        extraType: {
            type: String,
            enum: ["none", "wide","no-ball", "bye", "leg-bye"],
            default: "none"
        },

        isLegal: {
            type: Boolean,
            required: true,
            default: true
        },

        wicketPushClaimed: Boolean,
        isWicket: {
            type: Boolean,
            default: false
        },

        wicketType: {
            type: String,
            enum: [
                "bowled",
                "caught",
                "run-out",
                "lbw",
                "stumped",
                "hit-wicket",
                "other",
                null
            ],
            default: null
        },

        commentary: {
          type: String,
          default: ""  
        }


    },
    {
        timestamps: true
    }
);


ballSchema.index(
  { match: 1, seq: 1 },
  {
    unique: true
  }
);

ballSchema.index(
  { match: 1, providerBallId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      providerBallId: { $type: "number" }
    }
  }
);

const Ball = mongoose.model("Ball", ballSchema);
export default Ball;
