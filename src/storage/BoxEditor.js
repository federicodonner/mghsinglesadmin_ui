import React, { useState, useEffect } from "react";
import Button from "@mui/material/Button";
import Checkbox from "@mui/material/Checkbox";
import Chip from "@mui/material/Chip";
import TextField from "@mui/material/TextField";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import texts from "../data/texts";
import PreviewCarta from "../elementos/PreviewCarta";
import CardPager from "./CardPager";
import { isFoil, finishLabel } from "../utils/finishes";
import { gradeParts } from "../utils/grade";
import "./binder.css";

// A box holds hundreds of copies, and a single endless list makes the page
// heavy and the scrollbar useless. Ten rows fit on a screen without
// scrolling, so a page starts at ten; the larger sizes are for working
// through a long box without paging.
const PAGE_SIZES = [10, 25, 50, 100];

// One row of a box.
function Row({ card, sortable, mutate, withdrawable, onDuplicate, onRemove, onWithdraw, onEditVersion, position, found, selected, onToggle }) {
  return (
    <Stack
      direction="row"
      spacing={1.5}
      alignItems="center"
      className={`boxRow${found ? " foundCard" : ""}`}
    >
      {/* Only a sorted box can be reordered — a checkbox in an unsorted box
          would promise an order it does not keep. */}
      {sortable && (
        <Checkbox
          size="small"
          checked={selected}
          onChange={onToggle}
          inputProps={{ "aria-label": texts.SELECT_TO_MOVE }}
          sx={{ p: 0.5 }}
        />
      )}
      {position != null && (
        <Typography variant="caption" color="text.secondary" sx={{ width: 28 }}>
          #{position}
        </Typography>
      )}
      <PreviewCarta
        image={card.image}
        name={card.name}
        small
        sx={{ width: 38, height: 53, borderRadius: 0.5 }}
      />
      <Typography sx={{ fontWeight: 600, flex: "1 1 160px", minWidth: 0 }}>
        {card.name}
      </Typography>
      <Typography variant="body2" color="text.secondary">
        {card.cardsetname}
      </Typography>
      {gradeParts(card).map((part) => (
        <Chip key={part} size="small" variant="outlined" label={part} />
      ))}
      {isFoil(card.variant) && (
        <Chip size="small" color="secondary" label={finishLabel(card.variant)} />
      )}
      {/* Another copy of the same printing: next to this one in a sorted
          box, simply in the box when nothing has a place. */}
      {mutate && onDuplicate && (
        <Button
          size="small"
          variant="outlined"
          sx={{ ml: "auto" }}
          onClick={() => onDuplicate(card.placementid)}
        >
          {texts.DUPLICATE_COPY}
        </Button>
      )}
      {mutate && onEditVersion && (
        <Button
          size="small"
          variant="outlined"
          sx={{ ml: onDuplicate ? 0 : "auto" }}
          onClick={() => onEditVersion(card)}
        >
          {texts.CHANGE_VERSION}
        </Button>
      )}
      {mutate && (
        <Button
          size="small"
          variant="outlined"
          color="error"
          sx={{ ml: onDuplicate || onEditVersion ? 0 : "auto" }}
          onClick={() => onRemove(card.placementid)}
        >
          {texts.REMOVE_FROM_CONTAINER}
        </Button>
      )}
      {/* The box is on the shop's shelf, so the customer cannot take the card
          out — but they can ask for it, and the shop's queue does the rest. */}
      {!mutate && withdrawable && (
        <Button
          size="small"
          variant="outlined"
          sx={{ ml: "auto" }}
          onClick={() => onWithdraw(card.placementid)}
        >
          {texts.REQUEST_WITHDRAWAL}
        </Button>
      )}
    </Stack>
  );
}

// A box, as a list.
//
// A sorted box keeps an order the customer sets. It is reordered by ticking
// rows (on any page — the selection survives paging) and sending them to a
// position: they land there together, in their current relative order. (Drag
// and drop is gone: with the box paginated it could not cross a page.) An unsorted box has no order to keep, so
// it is listed alphabetically — which is the only arrangement that helps when
// nothing is in any particular place.
// `arrange` reorders (whoever holds the box); `mutate` removes copies (only
// the owner of the cards).
export default function BoxEditor({
  unit,
  arrange,
  mutate,
  withdrawable,
  onDuplicate,
  onRemove,
  onReorder,
  onWithdraw,
  onEditVersion,
  found = null,
}) {
  const sortable = unit.type === "sorted_box" && arrange;

  // The order on screen, owned locally so a drop lands INSTANTLY: rendering
  // straight from the prop meant the old order held until the server
  // round-trip finished, and dnd-kit visibly animated the row back and then
  // forward again. The prop resyncs this whenever the parent reloads, which
  // also puts the truth back if a save ever fails.
  const [ordered, setOrdered] = useState(unit.cards ?? []);
  useEffect(() => {
    setOrdered(unit.cards ?? []);
  }, [unit.cards]);

  const cards =
    unit.type === "sorted_box"
      ? ordered
      : (unit.cards ?? [])
          .slice()
          .sort((a, b) => (a.name ?? "").localeCompare(b.name ?? ""));

  // Clamped rather than reset: removing the last card of the last page must
  // land on the (new) last page, not jump back to the first.
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(PAGE_SIZES[0]);
  const pageCount = Math.max(1, Math.ceil(cards.length / pageSize));
  const curPage = Math.min(page, pageCount);
  const offset = (curPage - 1) * pageSize;
  const visible = cards.slice(offset, offset + pageSize);

  // A search from the page above: turn to the page holding the first copy.
  useEffect(() => {
    if (!found) return;
    const index = cards.findIndex((c) => found.placementids.has(c.placementid));
    if (index >= 0) setPage(Math.floor(index / pageSize) + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [found?.nonce]);

  // The rows ticked for a move, by placement id; kept across pages.
  const [selected, setSelected] = useState(() => new Set());
  const [target, setTarget] = useState("");
  // The rows just moved, highlighted for a moment so they can be found.
  const [moved, setMoved] = useState(null);
  useEffect(() => {
    if (!moved) return;
    // Once the page has turned, bring the moved block on screen.
    const scroll = setTimeout(() => {
      document
        .querySelector(".boxRow.foundCard")
        ?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 120);
    const t = setTimeout(() => setMoved(null), 4000);
    return () => {
      clearTimeout(scroll);
      clearTimeout(t);
    };
  }, [moved]);
  // A reload can drop a ticked copy (removed elsewhere); forget it.
  useEffect(() => {
    setSelected((prev) => {
      const ids = new Set(cards.map((c) => c.placementid));
      const next = new Set([...prev].filter((id) => ids.has(id)));
      return next.size === prev.size ? prev : next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unit.cards]);

  function toggle(placementid) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(placementid)) next.delete(placementid);
      else next.add(placementid);
      return next;
    });
  }

  // The highest position the selection can start at: the whole block has to
  // fit at the end of the box.
  const maxTarget = cards.length - selected.size + 1;
  const targetNumber = parseInt(target, 10);
  const validTarget =
    Number.isInteger(targetNumber) && targetNumber >= 1 && targetNumber <= maxTarget;

  // Take the ticked rows out (keeping their order), put them back as one
  // block starting at the chosen position, and save the whole box's order.
  function moveSelected() {
    if (!selected.size || !validTarget) return;
    const picked = cards.filter((c) => selected.has(c.placementid));
    const rest = cards.filter((c) => !selected.has(c.placementid));
    const at = targetNumber - 1;
    const next = [...rest.slice(0, at), ...picked, ...rest.slice(at)];
    // Screen first, server second, as the order on screen is the one saved.
    setOrdered(next);
    onReorder(next.map((c) => c.placementid));
    setMoved(new Set(selected));
    setSelected(new Set());
    setTarget("");
    setPage(Math.floor(at / pageSize) + 1);
  }

  const moveBar = sortable && selected.size > 0 && (
    <Stack
      direction="row"
      spacing={1.5}
      alignItems="center"
      flexWrap="wrap"
      useFlexGap
      className="boxMoveBar"
    >
      <Typography variant="body2" sx={{ fontWeight: 600 }}>
        {texts.SELECTED_TO_MOVE(selected.size)}
      </Typography>
      <TextField
        size="small"
        type="number"
        label={texts.MOVE_TO_POSITION}
        value={target}
        onChange={(e) => setTarget(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") moveSelected();
        }}
        slotProps={{ htmlInput: { min: 1, max: maxTarget } }}
        sx={{ width: 150 }}
      />
      <Button variant="contained" disabled={!validTarget} onClick={moveSelected}>
        {texts.MOVE_SELECTED}
      </Button>
      <Button variant="outlined" onClick={() => setSelected(new Set())}>
        {texts.CLEAR_SELECTION}
      </Button>
    </Stack>
  );

  const list = (
    <Stack spacing={0.75}>
      {visible.map((card, index) => (
        <Row
          key={card.placementid}
          card={card}
          sortable={sortable}
          mutate={mutate}
          withdrawable={withdrawable}
          onDuplicate={onDuplicate}
          onRemove={onRemove}
          onWithdraw={onWithdraw}
          onEditVersion={onEditVersion}
          position={unit.type === "sorted_box" ? offset + index + 1 : null}
          found={Boolean(
            found?.placementids.has(card.placementid) ||
              moved?.has(card.placementid)
          )}
          selected={selected.has(card.placementid)}
          onToggle={() => toggle(card.placementid)}
        />
      ))}
    </Stack>
  );

  const pager = (
    <CardPager
      total={cards.length}
      page={curPage}
      pageCount={pageCount}
      onPageChange={setPage}
      size={pageSize}
      sizes={PAGE_SIZES}
      onSizeChange={(size) => {
        setPageSize(size);
        setPage(1);
      }}
    />
  );

  return (
    <>
      {moveBar}
      {list}
      {pager}
      {/* Room below the pager while the bar floats, so it never covers the
          last rows or the page numbers. */}
      {moveBar && <div className="boxMoveBarSpacer" />}
    </>
  );
}
