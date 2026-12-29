import { database } from "../src/database.js";
import "dotenv/config";
if (process.env.NODE_ENV !== "development")
  throw Error("Development seed only");
const db = database(process.env.DATABASE_URL);
try {
  await db.business.upsert({
    where: { id: "00000000-0000-4000-8000-000000000001" },
    create: {
      id: "00000000-0000-4000-8000-000000000001",
      name: "Sample Store",
      settings: { create: {} },
    },
    update: {},
  });
} finally {
  await db.$disconnect();
}
