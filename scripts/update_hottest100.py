#!/usr/bin/env python3
"""Refresh regular Hottest 100 and the dedicated 2023 Like A Version countdown."""
import json
import re
import time
from datetime import date
from pathlib import Path
from urllib.parse import quote_plus

from selenium import webdriver
from selenium.common.exceptions import NoSuchElementException, StaleElementReferenceException, TimeoutException
from selenium.webdriver.chrome.options import Options
from selenium.webdriver.common.by import By
from selenium.webdriver.support import expected_conditions as EC
from selenium.webdriver.support.ui import Select, WebDriverWait

OUTPUT = Path("data/hottest100.json")
BASE = "https://www.abc.net.au/triplej/hottest100/archive/search/?year="
# Each annual countdown takes place in January of the following year. Only
# request completed calendar years; the in-progress year's archive page may
# expose a partial table and a different set of country filters.
CHARTS = [(str(year), "annual") for year in range(1993, date.today().year)] + [("2023 (Like A Version)", "like-a-version")]


def table_rows(driver):
    # Read the complete table in one JavaScript call. The ABC archive refreshes
    # its table dynamically, so fetching WebElements and then reading each
    # cell can hit StaleElementReferenceException between calls.
    rows = driver.execute_script("""
        return Array.from(document.querySelectorAll('#main table tbody tr')).map(row =>
          Array.from(row.querySelectorAll('td')).map(cell => cell.innerText.trim())
        );
    """)
    parsed = []
    for cells in rows:
        if len(cells) < 4:
            continue
        rank_text, artist, song = (cells[index].strip() for index in (1, 2, 3))
        rank_match = re.search(r"\d+", rank_text)
        if rank_match and artist and song:
            parsed.append({"rank": int(rank_match.group()), "artist": artist, "song": song})
    return parsed


def wait_for_rows(driver, timeout=12):
    try:
        WebDriverWait(driver, timeout).until(lambda browser: bool(table_rows(browser)))
    except TimeoutException:
        return []
    return table_rows(driver)


def select_and_wait(driver, option_value):
    try:
        before = driver.find_element(By.CSS_SELECTOR, "#main table tbody").get_attribute("innerHTML")
    except Exception:
        before = ""
    try:
        select_element = driver.find_elements(By.CSS_SELECTOR, "#main select")[-1]
        Select(select_element).select_by_value(option_value)
        WebDriverWait(driver, 3).until(
            lambda browser: browser.find_element(By.CSS_SELECTOR, "#main table tbody").get_attribute("innerHTML") != before
        )
        return table_rows(driver)
    except (NoSuchElementException, TimeoutException, StaleElementReferenceException):
        return table_rows(driver)


def scrape_chart(driver, countdown):
    driver.get(BASE + quote_plus(countdown))
    WebDriverWait(driver, 20).until(EC.presence_of_element_located((By.CSS_SELECTOR, "#main table tbody")))
    results = {row["rank"]: row for row in wait_for_rows(driver)}
    if len(results) >= 100:
        return list(results.values())

    selects = driver.find_elements(By.CSS_SELECTOR, "#main select")
    country_select = selects[-1] if selects else None
    if country_select is not None:
        options = [option.get_attribute("value") for option in Select(country_select).options[1:]]
        for option_value in options:
            for row in select_and_wait(driver, option_value):
                results[row["rank"]] = row
            if len(results) >= 100:
                break
    return [results[rank] for rank in sorted(results)]


def main():
    options = Options()
    options.add_argument("--headless=new")
    options.add_argument("--no-sandbox")
    options.add_argument("--disable-dev-shm-usage")
    options.add_argument("--window-size=1440,1200")
    driver = webdriver.Chrome(options=options)
    try:
        records = []
        for countdown, kind in CHARTS:
            rows = scrape_chart(driver, countdown)
            if len(rows) != 100:
                if kind == "annual" and countdown == str(date.today().year):
                    print(f"The {countdown} countdown is not in the archive yet; skipping it.")
                    continue
                raise RuntimeError(f"ABC archive returned {len(rows)} of 100 rows for {countdown!r}; keeping the current file unchanged.")
            for row in rows:
                records.append({
                    **row,
                    "countdown": countdown,
                    "year": int(re.match(r"\d{4}", countdown).group()),
                    "kind": kind,
                    "url": "https://www.abc.net.au/triplej/hottest100/archive/search/?year=" + quote_plus(countdown),
                })
            print(f"Read {len(rows)} entries for {countdown}.")
            time.sleep(0.25)
    finally:
        driver.quit()

    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text(json.dumps(records, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Saved {len(records)} Hottest 100 entries to {OUTPUT}.")


if __name__ == "__main__":
    main()
