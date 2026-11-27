import { Dashboard } from "@/components/dashboard/Dashboard";
import { ConfirmProvider } from "@/components/ui";

export default function Home() {
  return (
    <ConfirmProvider>
      <Dashboard />
    </ConfirmProvider>
  );
}
