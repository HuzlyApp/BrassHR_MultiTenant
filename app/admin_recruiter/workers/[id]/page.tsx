import { redirect } from "next/navigation";
import { adminWorkerProfileHref } from "../worker-profile-links";

/** Old worker links share the canonical profile's tenant-scoped missing-record state. */
export default async function WorkerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(adminWorkerProfileHref(id));
}
