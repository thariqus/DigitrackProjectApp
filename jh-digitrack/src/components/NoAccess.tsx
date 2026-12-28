import { ShieldX } from "lucide-react";

/** Shown in place of a module the user has no role for. */
export function NoAccess({ module }: { module: string }) {
  return (
    <div className="flex flex-col items-center justify-center min-h-[calc(90vh-4rem)]">
      <ShieldX className="w-16 h-16 text-red-500 mb-4" />
      <h1 className="text-4xl font-bold text-gray-900 mb-2">
        Unauthorized Access
      </h1>
      <p className="text-xl text-gray-600 mb-2">
        You have no access to {module}.
      </p>
      <p className="text-md text-gray-500">
        Please contact your administrator for access rights.
      </p>
    </div>
  );
}
