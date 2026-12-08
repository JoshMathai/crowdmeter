const facilities = [
  { id: "library", name: "Van Houten Library", category: "Library" },
  { id: "dining", name: "Campus Center Dining", category: "Dining" },
  { id: "wec", name: "Wellness and Events Center", category: "Recreation" }
];

const minute = 60 * 1000;
const reportCooldown = 10 * minute;
const currentWindow = 30 * minute;
const historyWindow = 7 * 24 * 60 * minute;
const campusHour = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  hour: "numeric",
  hourCycle: "h23"
});

function hasFacility(id) {
  return facilities.some(facility => facility.id === id);
}

function average(reports) {
  return reports.reduce((total, report) => total + report.level, 0) / reports.length;
}

function recentCrowd(reports, now) {
  const recent = reports.filter(report => report.at.getTime() >= now - currentWindow);
  if (recent.length === 0) return null;

  const score = average(recent);
  const label = score < 1.5 ? "Quiet" : score < 2.5 ? "Moderate" : "Busy";
  return {
    average: Math.round(score * 10) / 10,
    label,
    reportCount: recent.length,
    lastReportAt: new Date(Math.max(...recent.map(report => report.at.getTime())))
  };
}

function busiestHour(reports) {
  const byHour = new Map();

  for (const report of reports) {
    const hour = Number(campusHour.format(report.at));
    if (!byHour.has(hour)) byHour.set(hour, []);
    byHour.get(hour).push(report);
  }

  const ranked = Array.from(byHour, ([hour, entries]) => ({
    hour,
    count: entries.length,
    score: average(entries)
  }))
    .filter(entry => entry.count >= 2)
    .sort((a, b) => b.score - a.score || b.count - a.count || a.hour - b.hour);

  return ranked[0] ?? null;
}

export function addCrowdRoutes(app, { database, users, signedInUser }) {
  const reports = database.collection("crowdReports");

  app.get("/api/facilities", async (request, response) => {
    const q = typeof request.query.q === "string" ? request.query.q.trim().toLowerCase().slice(0, 80) : "";
    const category = typeof request.query.category === "string" ? request.query.category : "";
    const favoritesOnly = request.query.favorites === "1";
    const now = Date.now();
    const since = new Date(now - historyWindow);
    const [user, allReports] = await Promise.all([
      signedInUser(request),
      reports.aggregate([
        { $match: { "entries.at": { $gte: since } } },
        { $unwind: "$entries" },
        { $match: { "entries.at": { $gte: since, $lte: new Date(now) } } },
        { $replaceWith: "$entries" }
      ]).toArray()
    ]);
    const favorites = Array.isArray(user?.favoriteFacilityIds) ? user.favoriteFacilityIds : [];

    const matches = facilities
      .filter(facility => facility.name.toLowerCase().includes(q))
      .filter(facility => !category || facility.category === category)
      .filter(facility => !favoritesOnly || favorites.includes(facility.id))
      .map(facility => {
        const entries = allReports.filter(report => report.facilityId === facility.id);
        return {
          ...facility,
          favorite: favorites.includes(facility.id),
          current: recentCrowd(entries, now),
          busiest: busiestHour(entries)
        };
      });

    response.json({
      signedIn: Boolean(user),
      emailVerified: user?.emailVerifiedAt instanceof Date,
      facilities: matches
    });
  });

  app.post("/api/reports", async (request, response) => {
    const user = await signedInUser(request);
    if (!user) return response.status(401).json({ error: "Sign in before reporting." });

    const { facilityId, level } = request.body || {};
    if (!hasFacility(facilityId) || ![1, 2, 3].includes(level)) {
      return response.status(400).json({ error: "Choose a facility and a valid crowd level." });
    }

    const now = new Date();

    // The same MongoDB write records the report and starts the account's cooldown.
    // If two requests race, the existing account ID makes the second upsert fail.
    try {
      await reports.updateOne(
        {
          _id: user._id,
          $or: [
            { lastAt: { $exists: false } },
            { lastAt: { $lte: new Date(now.getTime() - reportCooldown) } }
          ]
        },
        {
          $set: { lastAt: now },
          $push: { entries: { $each: [{ facilityId, level, at: now }], $slice: -1024 } }
        },
        { upsert: true }
      );
    } catch (error) {
      if (error.code !== 11000) throw error;
      return response.status(429).json({ error: "Wait 10 minutes between crowd reports." });
    }

    response.status(201).json({ message: "Crowd report saved." });
  });

  app.post("/api/favorites", async (request, response) => {
    const user = await signedInUser(request);
    if (!user) return response.status(401).json({ error: "Sign in before saving favorites." });

    const { facilityId, favorite } = request.body || {};
    if (!hasFacility(facilityId) || typeof favorite !== "boolean") {
      return response.status(400).json({ error: "Choose a valid facility." });
    }

    const change = favorite
      ? { $addToSet: { favoriteFacilityIds: facilityId } }
      : { $pull: { favoriteFacilityIds: facilityId } };
    await users.updateOne({ _id: user._id }, change);
    response.json({ message: favorite ? "Favorite saved." : "Favorite removed." });
  });
}
