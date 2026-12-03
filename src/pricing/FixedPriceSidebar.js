import React, { useState, useEffect, useRef } from "react";
import { toast } from "../utils/toast";
import { accessAPI } from "../utils/fetchFunctions";
import texts from "../data/texts";
import PreviewCarta from "../elementos/PreviewCarta";
import { finishesFor, finishLabel, isFoil } from "../utils/finishes";
import CatalogueSearch from "../storage/CatalogueSearch";
import "../storage/addCard.css";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Checkbox from "@mui/material/Checkbox";
import Chip from "@mui/material/Chip";
import FormControlLabel from "@mui/material/FormControlLabel";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";

// One page of printings. Big enough that most cards fit in one request, small
// enough that a basic land's 800+ printings stream in as you scroll.
const VERSIONS_PAGE = 60;

// The fix-a-price flow, shaped for the sidebar: the same name autocomplete and
// version browser as adding a card to a container, but each printing carries
// the two price boxes directly — fixing a price is one number per side, not a
// condition-and-quantity conversation. Each FINISH the printing was made in
// gets its own price line: foil and non-foil are different prices, and Fijar
// only touches stock rows of that printing in that finish. Pinning a version
// with no stock is fine — the price waits for the first copy.
// `initialName` pre-seeds the picked card, so opening this from the home page's
// "sin precio" list lands straight on that card's printings instead of a blank
// search. Mount it with a `key` tied to the card to re-seed for a new one.
export default function FixedPriceSidebar({ onFixed, initialName }) {
  const [chosenName, setChosenName] = useState(initialName ?? null);
  const [versions, setVersions] = useState([]);
  const [versionsTotal, setVersionsTotal] = useState(0);
  const [setFilter, setSetFilter] = useState("");
  const [versionsLoading, setVersionsLoading] = useState(false);
  // What has been typed into each price line, keyed by `scryfallid:finish`.
  const [edits, setEdits] = useState({});
  const [saving, setSaving] = useState(null);

  // The first page of printings for the picked name and set filter. Debounced
  // because the filter refetches per keystroke; the cancelled flag keeps a
  // slow older answer from landing on top of a newer one.
  useEffect(() => {
    if (!chosenName) {
      setVersions([]);
      setVersionsTotal(0);
      return;
    }
    let cancelled = false;
    setVersionsLoading(true);
    const timer = setTimeout(() => {
      accessAPI(
        "GET",
        `card/versions/${encodeURIComponent(chosenName)}?exact=1&limit=${VERSIONS_PAGE}&offset=0` +
          (setFilter.trim() ? `&set=${encodeURIComponent(setFilter.trim())}` : ""),
        null,
        (response) => {
          if (cancelled) return;
          setVersions(response.cards);
          setVersionsTotal(response.total);
          setVersionsLoading(false);
        },
        (response) => {
          if (cancelled) return;
          toast(response.message);
          setVersionsLoading(false);
        }
      );
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [chosenName, setFilter]);

  // The pages after the first, pulled in as the bottom of the list scrolls
  // into view.
  const sentinelRef = useRef(null);
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries[0].isIntersecting) return;
        if (versionsLoading || versions.length >= versionsTotal) return;
        setVersionsLoading(true);
        accessAPI(
          "GET",
          `card/versions/${encodeURIComponent(chosenName)}?exact=1&limit=${VERSIONS_PAGE}&offset=${versions.length}` +
            (setFilter.trim() ? `&set=${encodeURIComponent(setFilter.trim())}` : ""),
          null,
          (response) => {
            setVersions((prev) => [...prev, ...response.cards]);
            setVersionsTotal(response.total);
            setVersionsLoading(false);
          },
          (response) => {
            toast(response.message);
            setVersionsLoading(false);
          }
        );
      },
      { rootMargin: "600px" }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [chosenName, setFilter, versions.length, versionsTotal, versionsLoading]);

  const keyOf = (version, finish) => `${version.scryfallid}:${finish}`;

  function edit(key, field, value) {
    setEdits((prev) => ({
      ...prev,
      [key]: { ...prev[key], [field]: value },
    }));
  }

  function fix(version, finish) {
    const key = keyOf(version, finish);
    const current = edits[key] ?? {};
    const price = (current.price ?? "").trim();
    // Sell price only (2026-09-02) — the buy price comes from CardKingdom's
    // buylist. `revert` makes it a soft pin that yields to CK when a reference
    // appears.
    if (!price) return;

    setSaving(key);
    accessAPI(
      "PUT",
      "admin/prices/fixed",
      {
        scryfallid: version.scryfallid,
        finish,
        price: Number(price),
        revert: Boolean(current.revert),
      },
      (response) => {
        setSaving(null);
        // Pinning an out-of-stock version is the point, not an error — the
        // price sits on the printing and stamps the first copy that arrives.
        toast(
          response.updated > 0
            ? `${texts.FIXED_SET_PREFIX}${response.updated}${texts.FIXED_SET_SUFFIX}`
            : texts.FIXED_SET_NO_STOCK,
          "success"
        );
        onFixed();
      },
      (response) => {
        setSaving(null);
        toast(response.message);
      }
    );
  }

  return (
    <Box>
      <CatalogueSearch
        onPick={(name) => {
          setChosenName(name);
          setSetFilter("");
        }}
      />
      {chosenName && (
        <>
          <Stack spacing={1} sx={{ mb: 1 }}>
            <TextField
              id="setFilter"
              size="small"
              label={texts.FILTER_BY_SET}
              value={setFilter}
              onChange={(e) => setSetFilter(e.target.value)}
              fullWidth
            />
            <Typography variant="caption" color="text.secondary">
              {versions.length} {texts.OF} {versionsTotal} {texts.VERSIONS}
            </Typography>
          </Stack>
          {!versionsLoading && versionsTotal === 0 && (
            <Alert severity="info">{texts.NO_VERSIONS}</Alert>
          )}
          <Stack>
            {/* The printing on top, then one price line per finish. */}
            {versions.map((version) => (
              <Stack
                key={version.scryfallid}
                spacing={0.75}
                sx={{ py: 1, borderBottom: "1px solid", borderColor: "divider" }}
              >
                <Stack direction="row" spacing={1} alignItems="center">
                  <PreviewCarta
                    image={version.image}
                    name={version.name}
                    small
                    sx={{ width: 32, height: 45, borderRadius: 0.5 }}
                  />
                  <Box sx={{ minWidth: 0 }}>
                    <Typography variant="body2" noWrap>
                      {version.cardsetname}
                    </Typography>
                    <Typography variant="caption" color="text.secondary">
                      {[
                        version.collectornumber && `#${version.collectornumber}`,
                        version.releasedatyear,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </Typography>
                  </Box>
                </Stack>
                {/* One line per finish: foil and non-foil are priced apart. */}
                {finishesFor(version).map((finish) => {
                  const key = keyOf(version, finish);
                  return (
                    <Stack
                      key={finish}
                      direction="row"
                      spacing={1}
                      alignItems="center"
                      sx={{ pl: 5 }}
                    >
                      <Chip
                        size="small"
                        color={isFoil(finish) ? "secondary" : "default"}
                        variant={isFoil(finish) ? "filled" : "outlined"}
                        label={finishLabel(finish)}
                        sx={{ width: 80 }}
                      />
                      <TextField
                        type="number"
                        size="small"
                        label={texts.COL_SELL}
                        inputProps={{ step: 0.01, min: 0 }}
                        value={edits[key]?.price ?? ""}
                        onChange={(e) => edit(key, "price", e.target.value)}
                        sx={{ width: 110 }}
                      />
                      <Button
                        size="small"
                        variant="outlined"
                        disabled={saving === key}
                        onClick={() => fix(version, finish)}
                      >
                        {texts.FIX_PRICE}
                      </Button>
                      <FormControlLabel
                        sx={{ m: 0 }}
                        control={
                          <Checkbox
                            size="small"
                            sx={{ p: 0.5 }}
                            checked={edits[key]?.revert ?? false}
                            onChange={(e) => edit(key, "revert", e.target.checked)}
                          />
                        }
                        label={
                          <Typography
                            variant="caption"
                            color="text.secondary"
                            sx={{ whiteSpace: "nowrap" }}
                          >
                            {texts.REVERT_TO_CK_SHORT}
                          </Typography>
                        }
                      />
                    </Stack>
                  );
                })}
              </Stack>
            ))}
          </Stack>
          {/* Watched by an IntersectionObserver: scrolling it into view loads
              the next page of printings. */}
          <div ref={sentinelRef} className="versionsSentinel">
            {versionsLoading && (
              <Typography variant="caption" color="text.secondary">
                {texts.LOADING_VERSIONS}
              </Typography>
            )}
          </div>
        </>
      )}
    </Box>
  );
}
