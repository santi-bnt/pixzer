import type { Metadata } from "next";
import { LegalPage, LegalSection } from "@/components/legal-page";

export const metadata: Metadata = {
  title: "Privacy · pixzer",
  description: "Draft privacy information for pixzer accounts and Google Drive storage.",
  robots: { index: false, follow: false },
};

export default function PrivacyPage() {
  return (
    <LegalPage
      title="Privacy"
      description="This draft describes the current pixzer account and Google Drive design. It must be reviewed and completed by the project operator before being treated as the published privacy policy."
    >
      <LegalSection title="Information pixzer handles">
        <p>
          Supabase Auth manages invited-account sign-in. pixzer uses account
          identifiers and profile and library metadata to provide a private,
          owner-scoped library. Passwords are handled by Supabase Auth and are
          not available to pixzer application code.
        </p>
        <p>
          If a user connects Google Drive, pixzer requests only the
          <code className="mx-1 rounded bg-surface-raised px-1">drive.file</code>
          scope. It is intended to cover files created by pixzer or explicitly
          opened/shared with it, not the user&apos;s entire Drive. The app stores
          Drive connection identifiers and encrypts the refresh token at rest
          with a server-only AES-256-GCM key. Short-lived access tokens are used
          by server requests.
        </p>
      </LegalSection>
      <LegalSection title="How game files are handled">
        <p>
          Upload bytes are sent from the browser to the connected user&apos;s Google
          Drive using resumable upload sessions. pixzer stores library metadata
          in Supabase. Downloads are authorized against the signed-in pixzer
          user and streamed through the pixzer server from that user&apos;s Drive;
          the transfer therefore passes through the hosting provider. Files are
          not made public by pixzer.
        </p>
        <p>
          Connecting Drive does not transfer ownership of a file to pixzer or
          place it in a shared pixzer account. Disconnecting Drive revokes or
          removes the stored connection but does not delete files from Google
          Drive. A user can revoke pixzer in their Google Account settings.
          Deleting a library game requests deletion of its verified, owner-held
          Drive file and removes its pixzer metadata after provider confirmation.
        </p>
      </LegalSection>
      <LegalSection title="Service providers and disclosure">
        <p>
          Supabase provides authentication and database services, Google
          provides OAuth and Drive storage, and Vercel hosts the application
          and server download route. Those providers process data as needed to
          operate their services under their own terms and privacy notices.
          This draft does not make a final claim about whether the operator
          sells data, uses it for advertising, or uses it for AI training.
          The operator must confirm those practices before publishing a final
          policy.
        </p>
        <p>
          Google data is used only to connect the user&apos;s own Drive, manage
          pixzer-associated files, verify uploaded file metadata, and stream
          authorized downloads, subject to confirmation of the operator&apos;s
          full data practices before publication.
        </p>
      </LegalSection>
      <LegalSection title="Retention, deletion, and revocation">
        <p>
          Drive files remain in the user&apos;s Drive until the user deletes them or
          uses pixzer&apos;s verified game deletion flow. Disconnecting or revoking
          access does not automatically delete Drive files. If access is
          revoked, pixzer can no longer manage those files until the user
          reconnects the same Drive account.
        </p>
        <p>
          Library metadata is removed when the corresponding game is deleted.
          A public retention period for account/profile records and a
          self-service account deletion process have not yet been established;
          these must be specified before production OAuth publication.
        </p>
      </LegalSection>
      <LegalSection title="Operator and privacy contact">
        <p>
          The responsible legal operator, applicable jurisdiction, and a
          privacy contact address have not been provided. This is an explicit
          publication blocker; users must have a real contact channel before
          this draft can serve as a production privacy policy.
        </p>
      </LegalSection>
    </LegalPage>
  );
}
