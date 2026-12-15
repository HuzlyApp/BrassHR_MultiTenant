import Link from "next/link";

export function ResourceNotFound({ resource, href, listLabel }: { resource: string; href: string; listLabel: string }) {
  return <section role="status" className="my-8 rounded-xl border border-[#E5E7EB] bg-white p-6">
    <h1 className="text-lg font-semibold text-[#012352]">{resource} not found</h1>
    <p className="mt-2 text-sm text-[#64748B]">This record is unavailable or you do not have access to it.</p>
    <Link href={href} className="mt-4 inline-flex rounded-lg border border-[#CBD5E1] px-4 py-2 text-sm font-semibold">Back to {listLabel}</Link>
  </section>;
}
