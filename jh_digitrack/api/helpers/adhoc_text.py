"""Text people type into DigiSign, kept exactly as they typed it.

Frappe's HTML clean-up rewrites text with angle brackets ("<Vendor>"), so such text is saved
escaped, which is also safe wherever the desk shows it as HTML, and turned back when it is read.
"""

import html


def to_stored(text: str | None) -> str:
	text = (text or "").strip()
	# "&lt;" typed by hand is escaped too, so reading always gives back what was typed.
	needs_escape = "<" in text or ">" in text or html.unescape(text) != text
	return html.escape(text, quote=False) if needs_escape else text


def to_plain(text: str | None) -> str:
	return html.unescape(text or "")
