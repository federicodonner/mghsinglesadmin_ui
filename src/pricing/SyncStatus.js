import React, { useEffect, useState } from "react";
import Box from "@mui/material/Box";
import Chip from "@mui/material/Chip";
import Typography from "@mui/material/Typography";
import Title from "../elementos/Title";
import texts from "../data/texts";
import { accessAPI } from "../utils/fetchFunctions";

// "Is the data the shop prices from actually current?" — one line per
// scheduled job, read from GET admin/syncstatus (the run log).
//
// A job is flagged as late when its last real update is older than it should
// be given its schedule: CardKingdom is checked every 10 minutes and changes
// several times a day, Scryfall is daily, wishlists run every 10 minutes.
const SOURCES = {
  cardkingdom_prices: { label: texts.SYNC_PRICES, lateAfterHours: 24 },
  default_cards: { label: texts.SYNC_CATALOG, lateAfterHours: 48 },
  wishlist_match: { label: texts.SYNC_WISHLISTS, lateAfterHours: 1 },
};

const number = (n) => Number(n ?? 0).toLocaleString("es-UY");

function formatWhen(seconds) {
  const date = new Date(seconds * 1000);
  const pad = (n) => String(n).padStart(2, "0");
  return (
    `${pad(date.getDate())}/${pad(date.getMonth() + 1)} ` +
    `${pad(date.getHours())}:${pad(date.getMinutes())}`
  );
}

function ago(seconds) {
  const minutes = Math.max(0, Math.round((Date.now() / 1000 - seconds) / 60));
  if (minutes < 1) return texts.SYNC_JUST_NOW;
  if (minutes < 60) return `${texts.SYNC_AGO} ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${texts.SYNC_AGO} ${hours} h`;
  return `${texts.SYNC_AGO} ${Math.round(hours / 24)} ${texts.SYNC_DAYS}`;
}

// "dd/mm" out of whatever date the upstream stamped: CardKingdom's
// "2026-12-03 05:06:42" (its own clock) or Scryfall's ISO timestamp. Only the
// day is shown, so the time zone does not matter.
function upstreamDay(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value ?? "");
  return match ? `${match[3]}/${match[2]}` : null;
}

// What the last update did, in the words of each job.
function detail(run) {
  const { updated } = run;
  if (!updated) return null;
  const day = upstreamDay(updated.upstream);
  switch (run.source) {
    case "cardkingdom_prices":
      return [
        day && `${texts.SYNC_CK_LIST} ${day}`,
        `${number(updated.rows)} ${texts.SYNC_PRICES_CHANGED}`,
      ];
    case "default_cards":
      return [
        day && `${texts.SYNC_SCRYFALL_FILE} ${day}`,
        `${number(updated.rows)} ${texts.SYNC_CARDS}`,
      ];
    default:
      return [`${number(updated.rows)} ${texts.SYNC_MATCHES}`];
  }
}

function statusChip(run) {
  if (run.failed) return <Chip size="small" color="error" label={texts.SYNC_FAILED} />;
  if (!run.updated)
    return <Chip size="small" color="warning" label={texts.SYNC_NEVER} />;
  const hours = (Date.now() / 1000 - run.updated.at) / 3600;
  return hours > SOURCES[run.source].lateAfterHours ? (
    <Chip size="small" color="warning" label={texts.SYNC_LATE} />
  ) : (
    <Chip size="small" color="success" variant="outlined" label={texts.SYNC_OK} />
  );
}

export default function SyncStatus() {
  const [status, setStatus] = useState(null);

  useEffect(() => {
    // Informational: if it cannot load, the rest of the page still works.
    accessAPI(
      "GET",
      "admin/syncstatus",
      null,
      (response) => setStatus(response),
      () => setStatus(null)
    );
  }, []);

  if (!status) return null;
  const { prices } = status;

  return (
    // Last thing on the page: room below so it does not sit on the edge.
    <Box sx={{ mb: 6 }}>
      <Title title={texts.SYNC_TITLE} subtitle={texts.SYNC_HINT} />
      <Box className="syncTable">
        {status.runs.map((run) => (
          <Box className="syncRow" key={run.source}>
            <span className="syncName">{SOURCES[run.source]?.label ?? run.source}</span>
            <span>{statusChip(run)}</span>
            <Box>
              <Typography variant="body2">
                {run.updated
                  ? `${ago(run.updated.at)} (${formatWhen(run.updated.at)})`
                  : texts.SYNC_NEVER}
              </Typography>
              <Typography variant="caption" color="text.secondary">
                {[
                  ...(detail(run) ?? []),
                  // Scryfall logs its "nothing new" checks; say so when the
                  // last check is newer than the last download.
                  run.checked &&
                    run.updated &&
                    run.checked - run.updated.at > 3600 &&
                    `${texts.SYNC_CHECKED} ${ago(run.checked)}`,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </Typography>
              {run.failed && (
                <Typography
                  variant="caption"
                  color="error"
                  sx={{ display: "block" }}
                >
                  {`${formatWhen(run.failed.at)}: ${run.failed.error ?? ""}`}
                </Typography>
              )}
            </Box>
          </Box>
        ))}
      </Box>
      {prices && (
        <Typography variant="caption" color="text.secondary">
          {`${number(prices.printingsPriced)} ${texts.SYNC_COVERAGE_OF} ${number(
            prices.printingsTotal
          )} ${texts.SYNC_COVERAGE}`}
        </Typography>
      )}
    </Box>
  );
}
