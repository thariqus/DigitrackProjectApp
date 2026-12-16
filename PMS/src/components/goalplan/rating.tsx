import { FaStar } from "react-icons/fa";

// A 1-5 rating as five stars: that many filled (amber), the rest dim. Used where a bare
// rating number would show (Bell Curve, Admin Settings).
export function StarRow({ rating, className = "size-3" }: { rating: number; className?: string }) {
  const filled = Math.round(rating);
  return (
    <span className="inline-flex gap-px" title={`${filled} star${filled === 1 ? "" : "s"}`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <FaStar key={n} aria-hidden className={`${className} ${n <= filled ? "text-amber-400" : "text-gray-200"}`} />
      ))}
      <span className="sr-only">Rating {filled}</span>
    </span>
  );
}

// Plain-text stars for places that only take text, such as chart axis labels: 3 -> "★★★☆☆".
export const starText = (rating: number) => "★".repeat(Math.round(rating)) + "☆".repeat(5 - Math.round(rating));
