import { handleUpload } from "@vercel/blob/client";
import { requireAuth } from "../lib/auth.js";
import { statementPrefix, onboardingPrefix, isOwnedBlob, blobPathname } from "../lib/blob-paths.js";

const MAX_UPLOAD_BYTES = 25 * 1024 * 1024; // 25 MB

const allowedTypes = {
  pdf: "application/pdf",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  xls: "application/vnd.ms-excel",
  csv: "text/csv",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  zip: "application/zip"
};

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const user = await requireAuth(req, res);

  if (!user) return;

  try {
    const jsonResponse = await handleUpload({
      body: req.body,
      request: req,
      token: process.env.BLOB_READ_WRITE_TOKEN,

      onBeforeGenerateToken: async (pathname) => {
        // Admins also upload documents for a client to review.
        const reviewUpload = user.role === "admin" && /^reviews\/[0-9a-f-]{36}\//i.test(blobPathname(pathname) || "");
        if (
          !reviewUpload &&
          !isOwnedBlob(pathname, statementPrefix(user.id)) &&
          !isOwnedBlob(pathname, onboardingPrefix(user.id))
        ) {
          throw new Error("Invalid upload location.");
        }

        const ext = pathname.toLowerCase().split(".").pop();
        if (!allowedTypes[ext]) {
          throw new Error("This file type is not allowed.");
        }

        return {
          allowedContentTypes: [...new Set([...Object.values(allowedTypes), "application/x-zip-compressed", "application/octet-stream"])],
          maximumSizeInBytes: MAX_UPLOAD_BYTES,
          addRandomSuffix: true,
          allowOverwrite: false,
          tokenPayload: JSON.stringify({
            userId: user.id
          })
        };
      }
    });

    return res.status(200).json(jsonResponse);

  } catch (error) {
    console.error(error);

    return res.status(400).json({
      error: error.message || "Upload failed"
    });
  }
}