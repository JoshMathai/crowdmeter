import { createHash, randomBytes } from "node:crypto";
import { MongoClient } from "mongodb";

const username = (process.argv[2] || "").trim().toLowerCase();

if (!/^[a-z0-9_]{3,24}$/.test(username)) {
  console.error("Enter the CrowdMeter username after the script name.");
  process.exit(1);
}

const link = new URL("/verify.html", process.env.APP_ORIGIN);
const token = randomBytes(32).toString("hex");
link.hash = token;

const client = new MongoClient(process.env.MONGO_URI, {
  serverSelectionTimeoutMS: 5000
});

try {
  const users = client.db("crowdmeter").collection("users");
  const user = await users.findOneAndUpdate(
    { username, emailVerifiedAt: null },
    {
      $set: {
        emailVerificationTokenHash: createHash("sha256").update(token).digest("hex"),
        emailVerificationExpiresAt: new Date(Date.now() + 30 * 60 * 1000)
      }
    },
    { projection: { _id: 0, email: 1 }, returnDocument: "after" }
  );

  if (user) {
    console.log("Send to:", user.email);
    console.log(link.href);
  } else {
    console.error("No unverified account matches that username.");
    process.exitCode = 1;
  }
} finally {
  await client.close();
}

