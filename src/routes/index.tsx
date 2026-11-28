import { createFileRoute } from "@tanstack/react-router";
import { SieveDesk } from "@/components/sieve-desk";

export const Route = createFileRoute("/")({
  component: SieveDesk,
});
