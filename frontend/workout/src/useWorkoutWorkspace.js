import { confirmAction } from "../../web/src/nutri-controls";
import { useEffect, useRef, useState } from "react";
import {
  ApiFailure,
  request,
  validateCatalog,
  validateDetail,
  validatePage,
  validateDraftRecord,
  validateWeekly,
  webSession,
} from "./api.js";
import {
  draftAsRecord,
  initialDraft,
  toPayload,
  recordToDraft,
  mondayFor,
  nextDate,
} from "./workout.js";
import {
  readWorkspace,
  writeWorkspace,
  clearWorkspace,
} from "./local-workspace.js";
export const development =
  import.meta.env.DEV || import.meta.env.MODE === "development";
const readToken = () =>
  development
    ? sessionStorage.getItem("nutrimate-dev-token") || ""
    : window.nutriMateAuth?.getAccessToken?.() || "";
const route = () => {
  const m = location.hash.match(/^#\/workouts\/([^/]+)$/);
  return m
    ? { screen: "detail", id: decodeURIComponent(m[1]) }
    : {
        screen:
          location.hash.startsWith("#/health") ? "health" : location.hash === "#/progress"
            ? "report"
            : location.hash === "#/drafts"
              ? "drafts"
              : "history",
      };
};
const emptyMeta = () => ({
  editId: null,
  editRevision: null,
  draftId: null,
  draftRevision: 0,
});
const emptyFilters = () => ({ from: "", to: "", q: "", exerciseTypeId: "" });
export function useWorkoutWorkspace({ sharedSession = false, historyDate = "" } = {}) {
  const [token, setToken] = useState(() => sharedSession ? webSession : readToken()),
    [tokenInput, setTokenInput] = useState("");
  const [view, setView] = useState(route),
    [catalog, setCatalog] = useState([]),
    [rows, setRows] = useState([]),
    [nextCursor, setNextCursor] = useState(null),
    [detail, setDetail] = useState(null);
  const [draft, setDraft] = useState(null),
    [review, setReview] = useState(null),
    [submission, setSubmission] = useState(null),
    [meta, setMeta] = useState(emptyMeta);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(null),
    [notice, setNotice] = useState(""),
    [picker, setPicker] = useState(false),
    [search, setSearch] = useState("");
  const [scope, setScope] = useState(null),
    [recovery, setRecovery] = useState(null),
    [localIssue, setLocalIssue] = useState(false),
    [savedDrafts, setSavedDrafts] = useState([]),
    [report, setReport] = useState(null);
  const [week, setWeek] = useState(() => mondayFor()),
    [filters, setFilters] = useState(() => ({ ...emptyFilters(), from: historyDate, to: historyDate ? nextDate(historyDate) : "" })),
    [filterInputs, setFilterInputs] = useState(() => ({ ...emptyFilters(), from: historyDate, to: historyDate ? nextDate(historyDate) : "" }));
  const generation = useRef(0),
    saving = useRef(false),
    currentToken = useRef(token);
  currentToken.current = token;
  const locked = busy || !!submission;
  function clearLocal() {
    if (scope) {
      setLocalIssue(!clearWorkspace(scope));
    }
    setRecovery(null);
  }
  useEffect(() => {
    if (scope && (draft || submission))
      setLocalIssue(!writeWorkspace(scope, { draft, meta, submission }));
  }, [scope, draft, meta, submission]);
  useEffect(() => {
    let active = true;
    const handler = async () => {
      const destination = location.href;
      if (
        (draft || submission) &&
        !await confirmAction(
          "Rời nội dung đang dở? Phần đã giữ trên máy có thể khôi phục trong Nhật ký.",
        )
      ) {
        if (!active || destination !== location.href) return;
        history.replaceState(
          null,
          "",
          view.screen === "health" ? "#/health" : view.screen === "detail"
            ? "#/workouts/" + view.id
            : view.screen === "report"
              ? "#/progress"
              : view.screen === "drafts"
                ? "#/drafts"
                : location.pathname + location.search,
        );
        return;
      }
      if (!active || destination !== location.href) return;
      setDraft(null);
      setReview(null);
      setSubmission(null);
      setMeta(emptyMeta());
      setView(route());
    };
    window.addEventListener("hashchange", handler);
    return () => {
      active = false;
      window.removeEventListener("hashchange", handler);
    };
  }, [draft, submission, view]);
  useEffect(() => {
    if (sharedSession) return;
    const handler = () => switchToken(readToken(), true);
    window.addEventListener("nutrimate:session-changed", handler);
    return () =>
      window.removeEventListener("nutrimate:session-changed", handler);
  });
  function historyPath(cursor) {
    const params = new URLSearchParams();
    if (cursor) params.set("cursor", cursor);
    if (filters.from) {
      params.set("from", filters.from);
      params.set("to", filters.to);
    }
    if (filters.q) params.set("q", filters.q);
    if (filters.exerciseTypeId)
      params.set("exerciseTypeId", filters.exerciseTypeId);
    return "/workouts" + (params.size ? "?" + params : "");
  }
  useEffect(() => {
    const g = ++generation.current;
    setRows([]);
    setDetail(null);
    setNextCursor(null);
    setError(null);
    setReport(null);
    setSavedDrafts([]);
    if (!token) {
      setBusy(false);
      return;
    }
    setBusy(true);
    (async () => {
      try {
        const context = await request(token, "/workout-context");
        if (!/^[a-f0-9]{64}$/.test(context.storageScope))
          throw new ApiFailure("Không đọc được phạm vi lưu trên máy.");
        const list = validateCatalog(await request(token, "/exercise-types"));
        if (g !== generation.current) return;
        setScope(context.storageScope);
        setRecovery(readWorkspace(context.storageScope));
        setCatalog(list);
        if (view.screen === "detail") {
          const w = validateDetail(
            await request(token, "/workouts/" + encodeURIComponent(view.id)),
          );
          if (g === generation.current) setDetail(w);
        } else if (view.screen === "report") {
          const result = validateWeekly(
            await request(token, "/reports/workouts/weekly?weekStart=" + week),
          );
          if (g === generation.current) setReport(result);
        } else if (view.screen === "drafts") {
          const result = await request(token, "/workout-drafts");
          if (!Array.isArray(result))
            throw new ApiFailure("Danh sách nháp không hợp lệ.");
          if (g === generation.current) setSavedDrafts(result);
        } else if(view.screen !== "health") {
          const page = validatePage(await request(token, historyPath()));
          if (g === generation.current) {
            setRows(page.items);
            setNextCursor(page.nextCursor);
          }
        }
      } catch (e) {
        if (g === generation.current) setError(e);
      } finally {
        if (g === generation.current) setBusy(false);
      }
    })();
  }, [token, view, filters, week]);
  async function switchToken(value, external = false) {
    if (
      !external &&
      (draft || submission) &&
      !await confirmAction(
        "Đổi phiên? Nội dung trên máy được giữ riêng theo tài khoản, không gửi sang người mới.",
      )
    )
      return;
    generation.current++;
    saving.current = false;
    setBusy(false);
    setDraft(null);
    setReview(null);
    setSubmission(null);
    setScope(null);
    setRecovery(null);
    setCatalog([]);
    setRows([]);
    setDetail(null);
    setMeta(emptyMeta());
    setNotice("");
    setError(null);
    setPicker(false);
    setLocalIssue(false);
    if (development) {
      if (value) sessionStorage.setItem("nutrimate-dev-token", value);
      else sessionStorage.removeItem("nutrimate-dev-token");
    }
    setToken(value);
    setTokenInput("");
    setFilters(emptyFilters());
    setFilterInputs(emptyFilters());
    setWeek(mondayFor());
    setView(route());
  }
  async function navigate(screen, id) {
    if (busy) return;
    if (
      (draft || submission) &&
      !await confirmAction(
        "Rời biểu mẫu? Nội dung và thao tác đang dở được giữ trên máy để khôi phục.",
      )
    )
      return;
    setDraft(null);
    setSubmission(null);
    setReview(null);
    setMeta(emptyMeta());
    setPicker(false);
    setError(null);
    setNotice("");
    history.replaceState(
      null,
      "",
      screen === "health" ? "#/health" : screen === "detail"
        ? "#/workouts/" + encodeURIComponent(id)
        : screen === "report"
          ? "#/progress"
          : screen === "drafts"
            ? "#/drafts"
            : location.pathname + location.search,
    );
    setView({ screen, id });
  }
  function restoreLocal() {
    if (!recovery || busy) return;
    const saved = recovery;
    setDraft(saved.draft || null);
    setMeta(saved.meta || emptyMeta());
    setSubmission(saved.submission || null);
    setError(null);
    setPicker(false);
    setReview(null);
    if (
      saved.submission?.payload &&
      ["create", "update", "complete"].includes(saved.submission.kind)
    )
      setReview(draftAsRecord(saved.draft, catalog, saved.submission.payload));
    if (!saved.draft && saved.submission?.kind === "delete") {
      history.replaceState(null, "", "#/workouts/" + saved.submission.id);
      setView({ screen: "detail", id: saved.submission.id });
    }
    setNotice(
      "Đã khôi phục nội dung trên máy. Phần chưa gửi chưa có trên thiết bị khác.",
    );
  }
  async function discardLocal() {
    if (
      !await confirmAction(
        "Bỏ nội dung lưu trên máy? Nếu từng gửi mà chưa rõ kết quả, hãy xác minh trước.",
        { action: "Bỏ nội dung", danger: true },
      )
    )
      return;
    clearLocal();
  }
  function start() {
    if (locked) return;
    if (!draft && recovery) {
      restoreLocal();
      return;
    }
    if (!draft) {
      setDraft(initialDraft());
      setMeta(emptyMeta());
    }
    setPicker(false);
    setReview(null);
    setError(null);
    setNotice("");
  }
  function edit(change) {
    if (locked) return;
    setDraft((d) => ({ ...d, ...change }));
    setError(null);
    setNotice("");
  }
  function updateItem(index, change) {
    edit({
      items: draft.items.map((i, j) => (j === index ? { ...i, ...change } : i)),
    });
  }
  function updateSet(index, si, change) {
    updateItem(index, {
      sets: draft.items[index].sets.map((s, j) =>
        j === si ? { ...s, ...change } : s,
      ),
    });
  }
  function showReview() {
    try {
      const payload = toPayload(draft, catalog);
      setReview(draftAsRecord(draft, catalog, payload));
      setError(null);
    } catch (e) {
      setError(e);
    }
  }
  async function editWorkout() {
    if (!detail || locked) return;
    if (
      recovery &&
      !await confirmAction("Có nội dung khác giữ trên máy. Thay bằng bản sửa buổi này?")
    )
      return;
    clearLocal();
    setDraft(recordToDraft(detail));
    setMeta({
      ...emptyMeta(),
      editId: detail.id,
      editRevision: detail.revision,
    });
    setReview(null);
    setPicker(false);
    setError(null);
    setNotice(
      "Đang sửa phiên bản " +
        detail.revision +
        ". Báo cáo chỉ đổi sau khi lưu.",
    );
  }
  async function execute(op) {
    if (saving.current) return;
    saving.current = true;
    const g = generation.current,
      account = token;
    setSubmission(op);
    setBusy(true);
    setError(null);
    try {
      const result = await request(account, op.path, {
        method: op.method,
        payload: op.payload,
        key: op.key,
        revision: op.revision,
      });
      if (g !== generation.current || currentToken.current !== account) return;
      if (op.kind === "draft-save") {
        const saved = validateDraftRecord(result);
        setDraft({...saved.form,items:saved.form.items.map(i=>({...i,uiKey:crypto.randomUUID()}))});
        setMeta({
          ...emptyMeta(),
          draftId: saved.id,
          draftRevision: saved.revision,
        });
        setSubmission(null);
        setNotice(
          "Đã lưu nháp lên hệ thống. Có thể mở trên Android/web; chưa tính báo cáo.",
        );
      } else if (op.kind === "delete" || op.kind === "draft-delete") {
        if (result.deleted !== true)
          throw new ApiFailure("Chưa nhận được xác nhận xóa.");
        clearLocal();
        setDraft(null);
        setReview(null);
        setSubmission(null);
        setMeta(emptyMeta());
        setNotice(
          op.kind === "delete"
            ? "Đã xóa buổi. Báo cáo sẽ dùng dữ liệu mới."
            : "Đã xóa bản nháp.",
        );
        const screen = op.kind === "delete" ? "history" : "drafts";
        history.replaceState(
          null,
          "",
          screen === "drafts"
            ? "#/drafts"
            : location.pathname + location.search,
        );
        setView({ screen });
      } else {
        const w = validateDetail(result);
        clearLocal();
        setDraft(null);
        setReview(null);
        setSubmission(null);
        setMeta(emptyMeta());
        setDetail(w);
        setNotice(
          op.kind === "update" ? "Đã cập nhật buổi tập." : "Đã lưu buổi tập.",
        );
        history.replaceState(null, "", "#/workouts/" + w.id);
        setView({ screen: "detail", id: w.id });
      }
    } catch (e) {
      if (g === generation.current && currentToken.current === account) {
        setError(e);
        if (
          [400, 404, 410, 413, 422, 428].includes(e.status) ||
          ["REVISION_CONFLICT", "DRAFT_CONTROLLED_BY_CAMERA", "ANALYSIS_IMMUTABLE"].includes(e.code)
        ) {
          setSubmission(null);
          if (!draft) clearLocal();
        }
      }
    } finally {
      if (g === generation.current) {
        saving.current = false;
        setBusy(false);
      }
    }
  }
  function save() {
    if (submission) {
      execute(submission);
      return;
    }
    try {
      const payload = toPayload(draft, catalog);
      const op = {
        key: crypto.randomUUID(),
        payload,
        method: meta.editId ? "PUT" : "POST",
        kind: meta.editId ? "update" : meta.draftId ? "complete" : "create",
        path: meta.editId
          ? "/workouts/" + meta.editId
          : meta.draftId
            ? "/workout-drafts/" + meta.draftId + "/complete"
            : "/workouts",
        ...(meta.editId || meta.draftId
          ? { revision: meta.editId ? meta.editRevision : meta.draftRevision }
          : {}),
      };
      execute(op);
    } catch (e) {
      setError(e);
    }
  }
  function saveServerDraft() {
    if (locked || meta.editId) return;
    if(draft.items.some(i=>i.timerState&&i.timerState.phase!=="READY")){setError(new ApiFailure("Xác nhận hoặc bỏ đồng hồ đang dở trước khi lưu nháp lên hệ thống. Phần đang ghi vẫn được giữ trên máy."));return;}
    const id = meta.draftId || crypto.randomUUID();
    setMeta({ ...meta, draftId: id });
    execute({
      kind: "draft-save",
      id,
      path: "/workout-drafts/" + id,
      method: "PUT",
      key: crypto.randomUUID(),
      revision: meta.draftRevision,
      payload: { form: {...draft,items:draft.items.map(({timerState,uiKey,...item})=>item)} },
    });
  }
  async function openDraft(id) {
    if (locked) return;
    if (
      recovery &&
      !await confirmAction("Thay nội dung giữ trên máy bằng bản nháp hệ thống này?")
    )
      return;
    const g = generation.current;
    setBusy(true);
    setError(null);
    try {
      const saved = validateDraftRecord(
        await request(token, "/workout-drafts/" + id),
      );
      if (g !== generation.current) return;
      clearLocal();
      setDraft({...saved.form,items:saved.form.items.map(i=>({...i,uiKey:crypto.randomUUID()}))});
      setMeta({ ...emptyMeta(), draftId: id, draftRevision: saved.revision });
      setReview(null);
      setNotice("Bản nháp hệ thống · phiên bản " + saved.revision);
    } catch (e) {
      if (g === generation.current) setError(e);
    } finally {
      if (g === generation.current) setBusy(false);
    }
  }
  async function deleteWorkout() {
    if (!detail || locked) return;
    if (recovery) {
      setError(
        new ApiFailure(
          "Hãy khôi phục hoặc bỏ nội dung đang giữ trên máy trước khi xóa buổi khác.",
        ),
      );
      return;
    }
    if (
      await confirmAction('Xóa buổi "' + detail.name + '"? Buổi sẽ rời nhật ký và báo cáo.', { action: 'Xóa buổi', danger: true })
    )
      execute({
        kind: "delete",
        id: detail.id,
        path: "/workouts/" + detail.id,
        method: "DELETE",
        key: crypto.randomUUID(),
        revision: detail.revision,
      });
  }
  async function deleteServerDraft(d) {
    if (locked) return;
    if (recovery) {
      setError(
        new ApiFailure(
          "Hãy xử lý nội dung giữ trên máy trước khi xóa bản nháp hệ thống.",
        ),
      );
      return;
    }
    if (await confirmAction('Xóa bản nháp "' + d.name + '"?', { action: 'Xóa nháp', danger: true }))
      execute({
        kind: "draft-delete",
        id: d.id,
        path: "/workout-drafts/" + d.id,
        method: "DELETE",
        key: crypto.randomUUID(),
        revision: d.revision,
      });
  }
  async function conflictReload() {
    if (meta.editId) {
      if (await confirmAction("Đọc bản mới sẽ thay nội dung đang sửa. Tiếp tục?")) {
        const id = meta.editId;
        clearLocal();
        setDraft(null);
        setSubmission(null);
        setReview(null);
        setMeta(emptyMeta());
        setView({ screen: "detail", id });
      }
    } else if (meta.draftId) openDraft(meta.draftId);
    else setView({ ...view });
  }
  async function loadMore() {
    if (!nextCursor || busy) return;
    const g = generation.current;
    setBusy(true);
    setError(null);
    try {
      const page = validatePage(await request(token, historyPath(nextCursor)));
      if (g === generation.current) {
        setRows((old) => [
          ...new Map([...old, ...page.items].map((w) => [w.id, w])).values(),
        ]);
        setNextCursor(page.nextCursor);
      }
    } catch (e) {
      if (g === generation.current) setError(e);
    } finally {
      if (g === generation.current) setBusy(false);
    }
  }
  function applyFilters() {
    if (
      Boolean(filterInputs.from) !== Boolean(filterInputs.to) ||
      (filterInputs.from && filterInputs.from > filterInputs.to)
    ) {
      setError(
        new ApiFailure("Chọn đủ hai ngày, ngày đầu không sau ngày cuối."),
      );
      return;
    }
    setFilters({
      ...filterInputs,
      to: filterInputs.to ? nextDate(filterInputs.to) : "",
    });
  }
  function openDay(date) {
    const next = { ...emptyFilters(), from: date, to: nextDate(date) };
    setFilters(next);
    setFilterInputs({ ...next, to: date });
    navigate("history");
  }
  return {
    token,
    tokenInput,
    setTokenInput,
    view,
    setView,
    catalog,
    rows,
    nextCursor,
    detail,
    draft,
    review,
    setReview,
    submission,
    busy,
    error,
    setError,
    notice,
    picker,
    setPicker,
    search,
    setSearch,
    locked,
    switchToken,
    navigate,
    start,
    edit,
    updateItem,
    updateSet,
    showReview,
    save,
    loadMore,
    meta,
    recovery,
    restoreLocal,
    discardLocal,
    localIssue,
    savedDrafts,
    report,
    week,
    setWeek,
    filters,
    filterInputs,
    setFilterInputs,
    applyFilters,
    openDay,
    saveServerDraft,
    openDraft,
    deleteServerDraft,
    editWorkout,
    deleteWorkout,
    retryPending: () => submission && execute(submission),
    conflictReload,
  };
}
