import { Link } from "react-router";
import PageMeta from "../../components/common/PageMeta";
import JReflectIcon from "../../images/j-reflect-icon.png";

// Any /PMS address the portal does not have.
export default function NotFound() {
  return (
    <>
      <PageMeta title="Page not found | J-Reflect" description="This J-Reflect page does not exist." />
      <div className="flex min-h-screen flex-col items-center justify-center gap-5 bg-gray-50 p-6 text-center">
        <img src={JReflectIcon} alt="J-Reflect" className="h-20 w-auto" />
        <p className="text-5xl font-semibold text-[#972e26]">404</p>
        <div>
          <h1 className="text-lg font-semibold text-gray-800">Page not found</h1>
          <p className="mt-1 text-sm text-gray-600">This J-Reflect page does not exist or was moved.</p>
        </div>
        <Link to="/" className="inline-flex items-center rounded-md bg-[#972e26] px-4 py-2 text-sm font-medium text-white hover:bg-[#972e26]/90">
          Back to J-Reflect
        </Link>
        <p className="absolute bottom-6 text-xs text-gray-400">&copy; {new Date().getFullYear()} Jaleel Holdings</p>
      </div>
    </>
  );
}
