import path from "path";
import dotenv from "dotenv";

// apps/snw-api/.env, from src/config or dist/config alike. Never overrides what is already set,
// so the host's environment (Render, or apps/api/.env) wins. Dev settings only; see .env.example.
dotenv.config({ path: path.resolve(__dirname, "../../.env"), override: false });

export const MIN_SECRET_BYTES = 32;

/** Why snw-api must not start, or [] when the settings are usable. */
export const snwEnvProblems = (env: NodeJS.ProcessEnv = process.env): string[] => {
    const out: string[] = [];
    const secret = env.SNW_JWT_SECRET;
    if (!secret) out.push("SNW_JWT_SECRET is not set");
    else {
        if (Buffer.byteLength(secret) < MIN_SECRET_BYTES) out.push(`SNW_JWT_SECRET is shorter than ${MIN_SECRET_BYTES} bytes`);
        if (env.JWT_SECRET && secret === env.JWT_SECRET) out.push("SNW_JWT_SECRET is the same as JWT_SECRET");
    }
    if (env.SNW_SALT_ROUNDS !== undefined && env.SNW_SALT_ROUNDS !== "") {
        const n = Number(env.SNW_SALT_ROUNDS);
        if (!Number.isInteger(n) || n < 4 || n > 15) out.push("SNW_SALT_ROUNDS must be a whole number from 4 to 15");
    }
    return out;
};

export const assertSnwEnv = (env: NodeJS.ProcessEnv = process.env): void => {
    const problems = snwEnvProblems(env);
    if (problems.length) throw new Error(`Snack n Sweat settings: ${problems.join("; ")}`);
};

/** Read when used, not at import, so tests and the host can set them first. */
export const snwJwtSecret = (): string => {
    const s = process.env.SNW_JWT_SECRET;
    if (!s) throw new Error("SNW_JWT_SECRET is not set");
    return s;
};

export const snwSaltRounds = (): number => Number(process.env.SNW_SALT_ROUNDS) || 12;
