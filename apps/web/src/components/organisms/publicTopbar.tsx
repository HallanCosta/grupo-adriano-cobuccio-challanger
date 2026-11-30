import { TopbarBrand } from "@/components/molecules/topbarBrand";
import { TopbarFrame } from "@/components/molecules/topbarFrame";

/** Signed-out header: the same chrome as the account top bar, brand only. */
export const PublicTopbar = () => (
  <TopbarFrame>
    <TopbarBrand />
  </TopbarFrame>
);
