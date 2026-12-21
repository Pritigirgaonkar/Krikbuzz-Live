
import Match from "../models/Match.js";

export const getMatches = async (req, res) => {
  try {
    const { status } = req.query;

    const filter = {};

    if (status) {
      const allowedStatuses = ["live", "upcoming", "completed"];

      if (!allowedStatuses.includes(status)) {
        return res.status(400).json({
          message: "Invalid status. Use live, upcoming or completed."
        });
      }

      filter.status = status;
    }

    const matches = await Match.find(filter).sort({
      matchDate: 1
    });

    return res.status(200).json({
      totalMatches: matches.length,
      matches
    });

  } catch (error) {
    console.error("Get Matches Error:", error.message);

    return res.status(500).json({
      message: "Internal server error"
    });
  }
};
