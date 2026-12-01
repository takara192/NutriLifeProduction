"""Conservative Vietnamese schedule parser. Deterministic rules, not a language model.

Only explicit session counts, weekdays and clock times are extracted. Unrecognized fields
stay missing so the existing clarification/confirmation flow can ask the user.
"""
import re
import unicodedata

DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"]
NUMBERS = {"mot": 1, "hai": 2, "ba": 3, "bon": 4, "tu": 4, "nam": 5, "sau": 6, "bay": 7,
           "tam": 8, "chin": 9, "muoi": 10, "muoi mot": 11, "muoi hai": 12}
DAY_TOKEN = r"(?:[2-7]|hai|ba|tu|nam|sau|bay)"
NUMBER_TOKEN = r"(?:\d{1,3}|muoi hai|muoi mot|muoi|mot|hai|ba|bon|tu|nam|sau|bay|tam|chin)"
CLOCK = re.compile(
    rf"(?<![\w:])(?P<hour>{NUMBER_TOKEN})\s*(?::(?P<colon>\d{{2}})|"
    r"(?:gio|h)\s*(?P<minute>\d{1,2}|ruoi)?)(?:\s*(?P<period>sang|trua|chieu|toi|dem))?\b")


def normalized(text):
    text = unicodedata.normalize("NFD", text.lower().replace("đ", "d"))
    return "".join(c for c in text if unicodedata.category(c) != "Mn")


def number(value):
    return int(value) if value.isdecimal() else NUMBERS.get(value)


def weekdays(text):
    found = set()
    for match in re.finditer(rf"thu\s*({DAY_TOKEN})\b", text):
        found.add(DAYS[number(match[1]) - 2])
    if re.search(r"\bchu\s*nhat\b", text):
        found.add("sun")
    # Lists may omit the repeated word 'thứ': 'thứ 2, 4, 6'.
    for match in re.finditer(rf"thu\s*{DAY_TOKEN}(?:\s*(?:,|va)\s*(?:thu\s*)?{DAY_TOKEN}\b)+", text):
        values = re.findall(DAY_TOKEN, re.sub(r"\bthu\b|\bva\b", "", match[0]))
        found.update(DAYS[number(value) - 2] for value in values)
    for match in re.finditer(rf"tu\s+thu\s*({DAY_TOKEN})\s*(?:den|toi|-)\s*(?:thu\s*)?({DAY_TOKEN})\b", text):
        first, last = number(match[1]) - 2, number(match[2]) - 2
        if first <= last:
            found.update(DAYS[first:last + 1])
    if "cuoi tuan" in text:
        found.update(["sat", "sun"])
    if re.search(r"\b(?:hang ngay|moi ngay|ca tuan|tat ca cac ngay)\b", text):
        found.update(DAYS)
    return [day for day in DAYS if day in found]


def clocks(text):
    result = []
    for match in CLOCK.finditer(text):
        # Availability ranges are not a request to be reminded at either endpoint.
        clause = re.split(r"[,;.!?\n]", text[:match.start()])[-1]
        if re.search(r"\b(?:sau|truoc|tu|den)\s*$", clause):
            continue
        if "ranh" in clause and not re.search(r"\b(?:nhac|luc)\b", clause):
            continue
        hour = number(match["hour"])
        minute_text = match["colon"] or match["minute"] or "0"
        minute = 30 if minute_text == "ruoi" else int(minute_text)
        period = match["period"]
        if period and not 1 <= hour <= 12:
            continue
        if period in ("chieu", "toi", "dem") and hour < 12:
            hour += 12
        if period == "sang" and hour == 12:
            hour = 0
        if 0 <= hour <= 23 and 0 <= minute <= 59:
            result.append(f"{hour:02}:{minute:02}")
    return sorted(set(result))


def segments(text):
    return re.split(r"\n(?:cau hoi bo sung:[^\n]*\n)?(?:tra loi bo sung|tra loi):\s*", normalized(text))


def goal(text):
    count, days, times = None, [], []
    for part in segments(text):
        counts = list(re.finditer(rf"(?<!\w)({NUMBER_TOKEN})\s*buoi\b", part))
        if counts:
            value = number(counts[-1][1])
            count = value if value is not None and 1 <= value <= 7 else None
        chosen = weekdays(part)
        if chosen:
            days = chosen
        chosen_times = clocks(part)
        if chosen_times:
            times = chosen_times
    missing = []
    if count is None:
        missing.append("sessions_per_week")
    if not days:
        missing.append("free_days")
    if not times:
        missing.append("reminder_times")
    return {"sessions_per_week": count, "free_days": days, "reminder_times": times,
            "missing_fields": missing}


def week(text):
    matches = list(re.finditer(r"\btuan\s+(nay|sau|toi)\b", text))
    return ("this" if matches[-1][1] == "nay" else "next") if matches else None


def destination(text):
    for match in re.finditer(r"\b(?:sang|thanh|qua)\s+(?=thu\b|chu nhat\b|tuan\b|luc\b|\d)", text):
        # Do not mistake the period 'sáng' after a clock for a transfer command.
        if match[0].startswith("sang") and re.search(r"(?:gio|h)\s*(?:\d{1,2}|ruoi)?\s*$", text[:match.start()]):
            continue
        return text[:match.start()], text[match.end():]
    return text, None


def exception(text):
    result = {key: None for key in ("action", "weekday", "week", "original_time", "new_weekday", "new_week", "new_time")}
    for part in segments(text):
        if re.search(r"\b(?:doi|doi lich|doi gio|doi buoi|chuyen|doi sang)\b", part):
            result["action"] = "move"
        # In accentless text 'dời' and 'đổi' are both 'doi'.
        if re.search(r"\b(?:bo|huy|nghi|hoan)\s+(?:buoi|lan|tap|lich)\b", part):
            result["action"] = "skip"
        source, target = destination(part)
        days = weekdays(source)
        times = clocks(source)
        if target is not None:
            if len(days) == 1:
                result["weekday"] = days[0]
            if week(source):
                result["week"] = week(source)
            if len(times) == 1:
                result["original_time"] = times[0]
            target_days, target_times = weekdays(target), clocks(target)
            result["new_weekday"] = target_days[0] if len(target_days) == 1 else None
            result["new_week"] = week(target)
            result["new_time"] = target_times[0] if len(target_times) == 1 else None
        elif result["weekday"] is None:
            if len(days) == 1:
                result["weekday"] = days[0]
            result["week"] = week(source) or result["week"]
            if len(times) == 1:
                field = "new_time" if result["action"] == "move" else "original_time"
                result[field] = times[0]
        else:
            # A follow-up supplies the requested destination/day/time, preserving the source.
            if len(days) == 1:
                result["new_weekday"] = days[0]
            if week(source):
                result["new_week"] = week(source)
            if len(times) == 1:
                result["new_time"] = times[0]
    result["missing_fields"] = [key for key in ("action", "weekday") if result[key] is None]
    return result
