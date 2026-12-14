import { EmailOutboxStatus } from "@/lib/generated/prisma/enums";
import { Prisma } from "@/lib/generated/prisma/client";
import prisma from "@/lib/prisma";
import { requiredEnv } from "@/lib/env";
import { after } from "next/server";
import { Resend } from "resend";

const DEFAULT_BATCH_SIZE = 25;
const MAX_ATTEMPTS = 5;
const CLAIM_TIMEOUT_MINUTES = 10;
const MAX_ERROR_LENGTH = 500;

interface ClaimedEmail {
    id: string;
    recipient: string;
    subject: string;
    html: string;
    text: string;
    attempts: number;
}

export interface OutboxResult {
    sent: number;
    failed: number;
}

async function sendEmail(email: ClaimedEmail): Promise<void> {
    const resend = new Resend(requiredEnv("RESEND_API_KEY"));
    const { error } = await resend.emails.send({
        from: requiredEnv("EMAIL_FROM"),
        to: email.recipient,
        subject: email.subject,
        html: email.html,
        text: email.text,
    });

    if (error) {
        throw new Error(error.message);
    }
}

function retryDelay(attempts: number): Date {
    const minutes = Math.min(60 * 5 ** (attempts - 1), 6 * 60);
    return new Date(Date.now() + minutes * 60 * 1000);
}

async function markSent(id: string): Promise<void> {
    await prisma.emailOutbox.update({
        where: { id },
        data: {
            status: EmailOutboxStatus.SENT,
            sentAt: new Date(),
            lastError: null,
        },
    });
}

async function markFailed(email: ClaimedEmail, error: unknown): Promise<void> {
    const attempts = email.attempts + 1;
    const exhausted = attempts >= MAX_ATTEMPTS;
    const message = error instanceof Error ? error.message : String(error);

    await prisma.emailOutbox.update({
        where: { id: email.id },
        data: {
            status: exhausted ? EmailOutboxStatus.FAILED : EmailOutboxStatus.PENDING,
            attempts,
            nextAttemptAt: exhausted ? new Date() : retryDelay(attempts),
            lastError: message.slice(0, MAX_ERROR_LENGTH),
        },
    });
}

async function claimBatch(limit: number): Promise<ClaimedEmail[]> {
    return prisma.$queryRaw<ClaimedEmail[]>(Prisma.sql`
        UPDATE "EmailOutbox"
        SET "status" = 'PROCESSING'::"EmailOutboxStatus", "updatedAt" = NOW()
        WHERE "id" IN (
            SELECT "id"
            FROM "EmailOutbox"
            WHERE (
                "status" = 'PENDING'::"EmailOutboxStatus"
                AND "nextAttemptAt" <= NOW()
            ) OR (
                "status" = 'PROCESSING'::"EmailOutboxStatus"
                AND "updatedAt" < NOW() - make_interval(mins => ${CLAIM_TIMEOUT_MINUTES})
            )
            ORDER BY "createdAt" ASC
            LIMIT ${limit}
            FOR UPDATE SKIP LOCKED
        )
        RETURNING "id", "recipient", "subject", "html", "text", "attempts"
    `);
}

export async function processEmailOutbox(
    limit = DEFAULT_BATCH_SIZE,
): Promise<OutboxResult> {
    const emails = await claimBatch(limit);
    let sent = 0;
    let failed = 0;

    for (const email of emails) {
        try {
            await sendEmail(email);
            await markSent(email.id);
            sent += 1;
        } catch (error) {
            console.error(`Failed to send email ${email.id}:`, error);
            await markFailed(email, error);
            failed += 1;
        }
    }

    return { sent, failed };
}

export function scheduleOutboxProcessing(): void {
    try {
        after(async () => {
            try {
                await processEmailOutbox();
            } catch (error) {
                console.error("Email outbox processing failed:", error);
            }
        });
    } catch (error) {
        console.error("Unable to schedule email outbox processing:", error);
    }
}
