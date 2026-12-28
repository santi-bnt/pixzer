import type { Metadata } from "next";
import { LegalPage, LegalSection } from "@/components/legal-page";

export const metadata: Metadata = {
  title: "Terms · pixzer",
  description: "Draft terms for use of pixzer's invitation-only private library.",
  robots: { index: false, follow: false },
};

export default function TermsPage() {
  return (
    <LegalPage
      title="Terms of use"
      description="These draft terms describe the intended use of pixzer. The operator must provide and approve the legal details and applicable terms before these can be presented as final terms."
    >
      <LegalSection title="Invitation-only accounts">
        <p>
          pixzer is an invitation-only private library. Access depends on a
          valid invited account. Users must keep their account credentials
          secure and use only accounts and Google Drive connections they are
          authorized to control.
        </p>
      </LegalSection>
      <LegalSection title="Your files and rights">
        <p>
          Users are responsible for ensuring they have the rights and legal
          authority to store each file they upload. pixzer does not include or
          provide ROMs, BIOS files, firmware, or commercial game files. Console
          names and hardware imagery identify platform targets and do not imply
          endorsement or affiliation with their respective owners.
        </p>
        <p>
          Files connected through Google Drive remain in the user&apos;s own Drive.
          pixzer receives only the limited access granted through
          <code className="mx-1 rounded bg-surface-raised px-1">drive.file</code>
          and uses it for pixzer-associated files. Users can disconnect the
          connection or revoke it in Google Account settings; this does not
          delete files from Drive.
        </p>
      </LegalSection>
      <LegalSection title="Storage and current functionality">
        <p>
          pixzer applies application-side upload limits and verifies file
          metadata and integrity before marking a game as stored. A stored file
          is not necessarily playable: emulator support is not promised until
          it is implemented and validated for the target system and device.
        </p>
        <p>
          Google Drive, Supabase, and the hosting provider remain subject to
          their own availability, account, storage, and usage limits. Users
          should retain independent copies of files they cannot afford to lose.
        </p>
      </LegalSection>
      <LegalSection title="Deletion and disconnection">
        <p>
          A user may disconnect Drive without pixzer deleting Drive contents.
          The library deletion flow removes a file only after pixzer verifies
          that the file belongs to that user&apos;s connected Drive. Users can also
          manage or delete files directly in Google Drive.
        </p>
      </LegalSection>
      <LegalSection title="Operator and applicable terms">
        <p>
          The legal operator, contact channel, governing law, and dispute
          process have not been supplied. These details require the operator&apos;s
          review and must be completed before these draft terms are used as a
          production agreement.
        </p>
      </LegalSection>
    </LegalPage>
  );
}
