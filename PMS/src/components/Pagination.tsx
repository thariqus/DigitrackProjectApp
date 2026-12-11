// import React, { useState } from "react";

// function Pagination({ rowsPerPage, setRowsPerPage, currentPage, setCurrentPage, totalPages, handlePageChange }) {
//   const [open, setOpen] = useState(false);

//   const options = [10, 20, 30];

//   return (
//     <div className="flex gap-20 items-center mt-4 px-2">
//       <div className="flex items-center gap-2 relative">
//         <span>Show</span>

//         {/* Dropdown button */}
//         <div className="relative">
//           <button type="button"
//             onClick={() => setOpen(!open)}
//             className="border rounded px-3 py-1 flex items-center gap-1"
//           >
//             {rowsPerPage}
//             <svg
//               className={`w-4 h-4 transition-transform ${open ? "rotate-180" : ""}`}
//               fill="none"
//               stroke="currentColor"
//               viewBox="0 0 24 24"
//             >
//               <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
//             </svg>
//           </button>

//           {/* Dropdown menu */}
//           {open && (
//             <div className="absolute left-0 bottom-full mt-1 w-20 border rounded bg-white shadow-md z-[999]">
//               {options.map((opt) => (
//                 <div
//                   key={opt}
//                   onClick={() => {
//                     setRowsPerPage(opt);
//                     setCurrentPage(1);
//                     setOpen(false);
//                   }}
//                   className={`block w-full text-left px-3 py-1 hover:bg-gray-100 ${
//                     rowsPerPage === opt ? "bg-gray-200 font-medium" : ""
//                   }`}
//                 >
//                   {opt}
//                 </div>
//               ))}
//             </div>
//           )}
//         </div>

//         <span>entries</span>
//       </div>

//       {/* Pagination buttons */}
//       <div className="flex items-center gap-2 my-4">
//         <button
//           onClick={() => handlePageChange(currentPage - 1)}
//           disabled={currentPage === 1}
//           className="px-3 py-1 border rounded disabled:opacity-50"
//         >
//           Previous
//         </button>

//         {[...Array(totalPages)].map((_, i) => (
//           <button
//             key={i}
//             onClick={() => handlePageChange(i + 1)}
//             className={`px-3 py-1 border rounded ${
//               currentPage === i + 1 ? "bg-[#ffe4e6] text-gray-600" : ""
//             }`}
//           >
//             {i + 1}
//           </button>
//         ))}

//         <button
//           onClick={() => handlePageChange(currentPage + 1)}
//           disabled={currentPage === totalPages}
//           className="px-3 py-1 border rounded disabled:opacity-50"
//         >
//           Next
//         </button>
//       </div>
//     </div>
//   );
// }

// export default Pagination;



import { ChevronLeft, ChevronRight } from "lucide-react";
import { SelectBox } from "@/components/goalplan/fields";

interface PaginationProps {
  rowsPerPage: number;
  setRowsPerPage: (value: number) => void;
  currentPage: number;
  setCurrentPage?: (value: number) => void;
  totalPages: number;
  handlePageChange: (page: number) => void;
}

const PAGE_BASE = "inline-flex h-8 min-w-8 items-center justify-center gap-1 rounded-md border px-2 text-sm transition disabled:pointer-events-none disabled:opacity-40";
const PAGE_BTN = `${PAGE_BASE} border-gray-300 bg-white text-gray-700 hover:bg-gray-50`;
const PAGE_CURRENT = `${PAGE_BASE} border-[#972e26] bg-[#972e26] font-medium text-white`;

// Page numbers to show: the first, the last and two around the current page; "..." for a gap.
function pageList(current: number, total: number): (number | "...")[] {
  const pages = [...new Set([1, current - 1, current, current + 1, total])].filter((p) => p >= 1 && p <= total).sort((a, b) => a - b);
  return pages.flatMap((p, i) => (i && p - pages[i - 1] > 1 ? ["...", p] : [p])) as (number | "...")[];
}

// Rows per page on the left; previous, page numbers and next on the right. Same look on every screen.
function Pagination({ rowsPerPage, setRowsPerPage, currentPage, setCurrentPage, totalPages, handlePageChange }: PaginationProps) {
  const total = Math.max(1, totalPages);
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 py-1 text-sm text-gray-600">
      <label className="flex items-center gap-2">
        Rows per page
        <SelectBox
          aria-label="Rows per page"
          value={rowsPerPage}
          onChange={(e) => {
            setRowsPerPage(Number(e.target.value));
            (setCurrentPage ?? handlePageChange)(1);
          }}
          className="w-14"
        >
          {[10, 20, 30, 50].map((n) => <option key={n} value={n}>{n}</option>)}
        </SelectBox>
      </label>
      <nav className="flex items-center gap-1" aria-label="Pages">
        <button type="button" className={PAGE_BTN} disabled={currentPage <= 1} onClick={() => handlePageChange(currentPage - 1)}>
          <ChevronLeft className="size-4" /> Previous
        </button>
        {pageList(currentPage, total).map((p, i) =>
          p === "..." ? (
            <span key={`gap-${i}`} className="px-1 text-gray-400">...</span>
          ) : (
            <button
              key={p}
              type="button"
              aria-current={p === currentPage ? "page" : undefined}
              onClick={() => handlePageChange(p)}
              className={p === currentPage ? PAGE_CURRENT : PAGE_BTN}
            >
              {p}
            </button>
          )
        )}
        <button type="button" className={PAGE_BTN} disabled={currentPage >= total} onClick={() => handlePageChange(currentPage + 1)}>
          Next <ChevronRight className="size-4" />
        </button>
      </nav>
    </div>
  );
}

export default Pagination;
