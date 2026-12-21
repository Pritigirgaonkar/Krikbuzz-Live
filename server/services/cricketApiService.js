
const BASE_URL = "https://api.cricapi.com/v1";

// Common function to fetch cricket data
const fetchCricketData = async (endpoint, offset = 0) => {
  try {
    const apiKey = process.env.CRICKET_API_KEY;

    if (!apiKey) {
      throw new Error("CRICKET_API_KEY is missing in .env");
    }

    const url = new URL(`${BASE_URL}/${endpoint}`);

    url.searchParams.set("apikey", apiKey);
    url.searchParams.set("offset", String(offset));

    const response = await fetch(url);

    if (!response.ok) {
      throw new Error(`Cricket API error: ${response.status}`);
    }

    const result = await response.json();

    if (result.status !== "success") {
      throw new Error(
        result.reason || "Cricket API returned an unsuccessful response"
      );
    }

    return result;

  } catch (error) {
    console.error("Fetch Cricket Data Error:", error.message);
    throw error;
  }
};

// Fetch current matches
export const fetchCurrentMatches = async () => {
  const result = await fetchCricketData("currentMatches");

  return result.data || [];
};

// Fetch all matches - one page at a time
export const fetchAllMatches = async (offset = 0) => {
  const result = await fetchCricketData("matches", offset);

  return {
    matches: result.data || [],
    info: result.info || {}
  };
};
