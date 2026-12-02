import { Star } from "lucide-react";

// Same bands as the server (api/helpers/goal_rating.py), from the Phase 2 scope document.
const BANDS = [
  { from: 110, stars: 5, label: "Outstanding" },
  { from: 100, stars: 4, label: "Good Performance" },
  { from: 90, stars: 3, label: "Meets Basic Standards" },
  { from: 60, stars: 2, label: "Needs Improvement" },
  { from: -Infinity, stars: 1, label: "Unsatisfactory" },
];

export interface Rating { stars: number; label: string; definition?: string }

export const ratingForScore = (score: number): Rating => BANDS.find((b) => score >= b.from)!;

// Stars and label of a rating; the definition shows on hover.
export function RatingBadge({ rating, prefix }: { rating: Rating; prefix?: string }) {
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap" title={rating.definition}>
      {prefix && <span>{prefix}</span>}
      <span className="inline-flex" aria-label={`${rating.stars} of 5 stars`}>
        {[1, 2, 3, 4, 5].map((n) => (
          <Star key={n} className={`size-3.5 ${n <= rating.stars ? "fill-[#972e26] text-[#972e26]" : "text-gray-300"}`} />
        ))}
      </span>
      <span className="font-semibold text-gray-800">{rating.label}</span>
    </span>
  );
}
