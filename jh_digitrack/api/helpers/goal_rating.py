"""Five-star rating bands from the Phase 2 scope document (section 10).

The same table is in PMS/src/components/goalplan/rating.ts for the live screens.
"""

from frappe.utils import flt

# (lowest weighted score, stars, label, definition), highest band first.
BANDS = (
	(110, 5, "Outstanding",
	 "Achievements consistently exceed expectations. Consistently demonstrates outstanding skills, "
	 "achievements, and contributions that greatly benefit the organization."),
	(100, 4, "Good Performance",
	 "Demonstrates good performance on a consistent basis. Surpasses expectations most of the time."),
	(90, 3, "Meets Basic Standards",
	 "Meets basic standards and requirements consistently. Occasionally surpasses expectations in the "
	 "quality and delivery of work."),
	(60, 2, "Needs Improvement",
	 "Meets some job requirements but falls short in several areas. There is room for improvement in "
	 "various aspects of job performance."),
	(float("-inf"), 1, "Unsatisfactory",
	 "Fails to achieve expected results and is deficient in meeting minimum expectations. Improvement is "
	 "needed to reach a competent level. Requires more than expected supervision."),
)


def rating_for_score(score):
	"""The band a weighted score falls in."""
	score = flt(score)
	for lowest, stars, label, definition in BANDS:
		if score >= lowest:
			return band(stars, label, definition)


def rating_for_stars(stars):
	"""The label and definition of a star rating (1 to 5), e.g. the final HR rating."""
	stars = round(flt(stars))
	for _lowest, band_stars, label, definition in BANDS:
		if band_stars == stars:
			return band(stars, label, definition)
	return None


def band(stars, label, definition):
	return {"stars": stars, "label": label, "definition": definition}
