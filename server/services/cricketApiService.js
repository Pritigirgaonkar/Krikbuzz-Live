
const BASE_URL = "https://cricket.sportmonks.com/api/v2.0";

const fetchCricketData = async (endpoint, params = {}, allowMissing = false, signal) => {
  const apiToken = process.env.SPORTMONKS_API_TOKEN;

  if (!apiToken) {
    throw new Error("SPORTMONKS_API_TOKEN is missing in .env");
  }

  const url = new URL(`${BASE_URL}/${endpoint}`);

  url.searchParams.set("api_token", apiToken);

  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null) {
      url.searchParams.set(key, String(value));
    }
  });

  const timeout = AbortSignal.timeout(10000);
  const response = await fetch(url, {
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    redirect: "error"
  });
  if (!response.ok && !(allowMissing && response.status === 404)) {
    const retry = response.headers.get("retry-after");
    const retryMs = Number(retry) * 1000 || Date.parse(retry) - Date.now();
    throw Object.assign(new Error("Sportmonks request failed"), {
      status: response.status, retryMs: retryMs > 0 ? retryMs : 0
    });
  }
  if (response.status === 404 && allowMissing) {
    return { data: null };
  }
  const result = await response.json();

  if (!response.ok || result.message === "Unauthorized") {
    throw new Error(
      result.message || `Sportmonks API error: ${response.status}`
    );
  }

  return result;
};

// Fetch current day's matches and live scores


export const fetchCurrentMatches = async () => {
  const result = await fetchCricketData("livescores", {
    include: "runs,batting,bowling,balls,localteam,visitorteam"
  });

  console.log("Sportmonks Live API response:", {
    total: result.data?.length || 0,
    pagination: result.meta || null,
    message: result.message || null
  });

  return result.data || [];
};



const fixtureIncludes = "localteam,visitorteam,league,season,runs,venue";
let pageSize;

export const fetchFixture = async (id) => {
  if (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id))) {
    throw new RangeError("Invalid fixture ID");
  }
  const result = await fetchCricketData(`fixtures/${id}`, { include: fixtureIncludes }, true);
  return result.data;
};

const fetchPage = async (page) => {
  const { data, meta } = await fetchCricketData("fixtures", {
    page, include: fixtureIncludes
  });
  if (!Array.isArray(data) || !Number.isSafeInteger(meta?.per_page) ||
      meta.per_page < 1 || meta.current_page !== page) {
    throw new Error("Invalid Sportmonks page");
  }
  pageSize = meta.per_page;
  // Only expose pagination numbers, never provider links containing credentials.
  const { current_page, per_page, last_page, total, from, to } = meta;
  return { matches: data, info: { current_page, per_page, last_page, total, from, to } };
};

export const fetchAllMatches = async (offset = 0, page) => {
  if (page !== undefined) return fetchPage(page);
  if (!offset) return fetchPage(1);

  // Older clients send a record offset. Learn the page size once if needed.
  const first = pageSize ? null : await fetchPage(1);
  const target = Math.floor(offset / pageSize) + 1;
  return target === 1 && first ? first : fetchPage(target);
};

// Fetch complete match scorecard
export const fetchMatchScorecard = async (matchId) => {
  const result = await fetchCricketData(
    `fixtures/${encodeURIComponent(matchId)}`,
    {
      include: "runs,batting,bowling,scoreboards,lineup"
    }
  );

  return result.data;
};

// Fetch match ball-by-ball deliveries

export async function discoverLive(signal) {
  const result = await fetchCricketData("livescores", {}, false, signal);
  if (!Array.isArray(result.data)) throw new Error("Invalid live fixture list");
  return result.data;
}

export const fetchMatchDeliveries = async (matchId, signal) => {
  const result = await fetchCricketData(
    `fixtures/${encodeURIComponent(matchId)}`,
    {
      include: fixtureIncludes + ",balls,balls.batsman,balls.bowler,balls.score,scoreboards,batting"
    },
    true, signal
  );

  return result.data;
};

