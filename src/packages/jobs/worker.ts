import { eq, and, lt, or, isNull } from "drizzle-orm";
import { db, pool } from "../../db/index.js";
import { backgroundJobs } from "./schema.js";
import { randomUUID } from "node:crypto";

let isRunning = false;

// Simulated async task (e.g., registering app with external services, sending emails)
async function processAppRegistration(payload: any) {
  // Simulate network delay or external API call
  await new Promise(resolve => setTimeout(resolve, 500));
  
  // Simulate occasional failure for retry testing (10% chance)
  if (Math.random() < 0.1) {
    throw new Error("Simulated transient network failure");
  }
  
  console.log(`[JOB] Successfully processed app registration for project: ${payload.projectId}`);
}

async function processJob(job: any) {
  try {
    if (job.type === "app_registration") {
      await processAppRegistration(job.payload);
    } else {
      console.warn(`[JOB] Unknown job type: ${job.type}`);
    }

    // Mark as completed
    await db.update(backgroundJobs)
      .set({ status: "completed", updatedAt: new Date() })
      .where(eq(backgroundJobs.id, job.id));
      
  } catch (error: any) {
    const attempts = job.attempts + 1;
    const maxAttempts = job.maxAttempts || 3;

    if (attempts >= maxAttempts) {
      // Mark as failed permanently
      await db.update(backgroundJobs)
        .set({ 
          status: "failed", 
          attempts, 
          error: error.message, 
          updatedAt: new Date() 
        })
        .where(eq(backgroundJobs.id, job.id));
      console.error(`[JOB] Job ${job.id} failed permanently after ${attempts} attempts:`, error.message);
    } else {
      // Mark as pending for retry
      await db.update(backgroundJobs)
        .set({ 
          status: "pending", 
          attempts, 
          error: error.message, 
          updatedAt: new Date() 
        })
        .where(eq(backgroundJobs.id, job.id));
      console.warn(`[JOB] Job ${job.id} failed (attempt ${attempts}/${maxAttempts}), scheduled for retry.`);
    }
  }
}

export async function startBackgroundWorker() {
  if (isRunning) return;
  isRunning = true;
  console.log("[WORKER] Background job worker started.");

  const poll = async () => {
    if (!isRunning) return;

    try {
      // Fetch up to 5 pending jobs
      const jobs = await db.select().from(backgroundJobs)
        .where(and(
          eq(backgroundJobs.status, "pending"),
          lt(backgroundJobs.attempts, backgroundJobs.maxAttempts)
        ))
        .limit(5);

      for (const job of jobs) {
        // Optimistically mark as processing to prevent double execution
        await db.update(backgroundJobs)
          .set({ status: "processing", updatedAt: new Date() })
          .where(eq(backgroundJobs.id, job.id));
        
        // Process asynchronously without blocking the poll loop
        processJob(job).catch(err => console.error("[WORKER] Unhandled job error:", err));
      }
    } catch (err) {
      console.error("[WORKER] Polling error:", err);
    }

    // Poll every 2 seconds
    setTimeout(poll, 2000);
  };

  poll();
}

export function stopBackgroundWorker() {
  isRunning = false;
  console.log("[WORKER] Background job worker stopped.");
}

// Helper to enqueue a job
export async function enqueueJob(type: string, payload: any, maxAttempts = 3) {
  const jobId = randomUUID();
  await db.insert(backgroundJobs).values({
    id: jobId,
    type,
    payload,
    status: "pending",
    attempts: 0,
    maxAttempts,
  });
  return jobId;
}
