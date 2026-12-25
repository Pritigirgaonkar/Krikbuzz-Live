import mongoose from "mongoose";

const teamSchema = new mongoose.Schema(
    {
        providerTeamId: String,
        imagePath: String,
        name:{
         type: String,
         required: true,
         trim: true

        },

        shortName: {
          type: String,
          required: true,
          uppercase: true,
          trim: true  
        },
    },
    { _id: false }
    
);

const scoreSchema = new mongoose.Schema(
    {
        runs: {
          type: Number,
          default: 0,
          min: 0  
        },

        wickets: {
          type: Number,
          default: 0,
          min: 0,
          max: 10

        },

        legalBalls: {
            type: Number,
            default: 0,
            min: 0
        }
    },
    { _id: false}
);

scoreSchema.virtual("overs").get(function () {
  return Math.floor(this.legalBalls / 6) + "." + this.legalBalls % 6;
});
scoreSchema.virtual("runRate").get(function () {
  return this.legalBalls ? Number((this.runs * 6 / this.legalBalls).toFixed(2)) : 0;
});
scoreSchema.set("toJSON", { virtuals: true });

const inningsSchema = new mongoose.Schema(
    {
        inningsNumber: {
          type: Number,
          required: true,
          min: 1,
          max: 4  
        },

        battingTeam: {
          type: String,
          required: true  
        },

        score: {
          type: scoreSchema,
          default: () => ({})
        }

    },
    { _id: false}
);

const matchSchema = new mongoose.Schema(
    {
        title: {
          type: String,
          required: true,
          trim: true  
        },

        provider: {
        type: String,
        default: "cricketdata"
        },

        providerMatchId: {
        type: String,
        trim: true
        },

        matchType: {
        type: String,
        trim: true
        },

        venue: {
        type: String,
        trim: true
        },

        matchDate: {
        type: Date
        },

        seriesName: {
        type: String,
        trim: true
        },

        teamA: {
            type: teamSchema,
            required: true
        },
        
        teamB: {
            type: teamSchema,
            required: true
        },

        providerStatus: String,
        providerLive: Boolean,
        status: {
          type: String,
          enum: ["upcoming", "live", "completed"],
          default: "upcoming"  
        },

        currentInnings: {
          type: Number,
          default: 1,
          min: 1, 
          max: 4  
        },

        innings: {
          type: [inningsSchema],
          default: []  
        },

        summaries: { type: Map, of: new mongoose.Schema({
          inningsNumber: Number, source: String, highlights: [String], fingerprint: String
        }, { _id: false }) },
        demoOwner: String,
        demoLeaseUntil: Date,
        demoCycle: Number,
        demoStart: Number,
        isDemo: {
          type: Boolean,
          default: false  
        }

    },
    {
        timestamps: true
    }
);

matchSchema.index(
    { provider: 1, providerMatchId: 1 },
    {
        unique: true,
        partialFilterExpression: {
            providerMatchId: { $type: "string" }
        }
    }
);

const Match = mongoose.model("Match", matchSchema);
export default Match;
