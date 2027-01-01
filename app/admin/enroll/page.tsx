import { AdminPasskeyEnrollment } from "@/components/admin/admin-passkey-enrollment"

interface AdminEnrollmentPageProps {
  searchParams: Promise<{ token?: string | string[] }>
}

export default async function AdminEnrollmentPage({
  searchParams,
}: AdminEnrollmentPageProps) {
  const params = await searchParams
  return (
    <AdminPasskeyEnrollment
      invitationToken={typeof params.token === "string" ? params.token : ""}
    />
  )
}
