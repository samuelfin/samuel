import { AdminShell } from "@/components/admin/admin-shell";
import { requireStaffRole } from "@/lib/auth/staff";
import { Processing } from "./processing";
import styles from "../../releases/desk.module.css";

export default async function ProcessingPage(){
  await requireStaffRole(["analyst","editor","financial_analyst"]);
  return <AdminShell title="Samuel Vault"><div className={styles.desk}>
    <h1>PDF processing</h1>
    <p>Private staging for your account. Sections and rows are suggestions. Verify against the original before recording figures.</p>
    <Processing/>
  </div></AdminShell>;
}
