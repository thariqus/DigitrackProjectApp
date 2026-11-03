import { Navigate } from "react-router";

import { useLspStore } from "../store";
import { roleLandingPath } from "../utils";

export default function LspLanding() {
  const { role } = useLspStore();
  return <Navigate to={roleLandingPath(role)} replace />;
}
