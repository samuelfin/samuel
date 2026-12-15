import type { Metadata } from "next";
import Link from "next/link";
import { DataTable, PageHeader, Panel, PanelGrid } from "@/components/terminal/ui";
import { allPublishedOffers } from "@/lib/data/public-offers";
import { listCompanies } from "@/lib/data/companies";
import {
  priceDescription,
  OFFER_TYPE_DISPLAY,
  SECURITY_TYPE_DISPLAY,
  POST_LISTING_DISPLAY,
} from "@/lib/public-offers/rendering";

export const metadata: Metadata = { title: "IPO Centre" };

export default async function IpoCentrePage() {
  const [offers, companies] = await Promise.all([
    allPublishedOffers(),
    listCompanies(),
  ]);

  const companyMap = new Map(companies.map((c) => [c.id, c]));

  function companyName(id: string): string {
    return companyMap.get(id)?.name ?? "Unknown company";
  }

  function companySlug(id: string): string | null {
    return companyMap.get(id)?.slug ?? null;
  }

  return (
    <>
      <PageHeader
        code="IPO"
        title="IPO Centre"
        description="Public offers — IPOs, rights issues and secondary offers — as reported in official documents. SFI never collects funds and nothing here is a recommendation."
      />
      <PanelGrid>
        <Panel title="Public offers" span={12} flush>
          <DataTable
            caption="Published public offers"
            columns={[
              { key: "company", label: "Company" },
              { key: "type", label: "Type" },
              { key: "security", label: "Security" },
              { key: "name", label: "Offer" },
              { key: "price", label: "Price" },
              { key: "status", label: "Status" },
            ]}
            rows={offers.map((o) => {
              const slug = companySlug(o.companyId);
              return {
                key: o.id,
                cells: {
                  company: slug ? (
                    <Link className="sym" href={`/terminal/companies/${slug}/ipo`}>
                      {companyName(o.companyId)}
                    </Link>
                  ) : (
                    companyName(o.companyId)
                  ),
                  type: OFFER_TYPE_DISPLAY[o.offerType],
                  security: SECURITY_TYPE_DISPLAY[o.securityType],
                  name: o.offerName,
                  price: priceDescription(o),
                  status: o.postListingStatus
                    ? POST_LISTING_DISPLAY[o.postListingStatus]
                    : o.withdrawalReason
                      ? "Withdrawn"
                      : "Active",
                },
              };
            })}
            empty={<p className="empty-state">No public offers yet.</p>}
          />
        </Panel>
      </PanelGrid>
    </>
  );
}
