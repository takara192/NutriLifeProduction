import { DateField, TimeField, ChoiceField } from "../../web/src/nutri-controls";
import { useEffect } from "react";
import { useWorkoutWorkspace, development } from "./useWorkoutWorkspace.js";
import React from "react";
import {HealthConnectPanel,CombinedReport} from "./HealthConnectPanel.jsx";
import {ActivityTimer} from './ActivityTimer.jsx';
import { formatDate, formatDuration, mondayFor } from "./workout.js";
function ErrorMessage({ error }) {
  return error ? (
    <div className="error" role="alert">
      <strong>{error.message}</strong>
      {Object.entries(error.fields || {}).map(([path, text]) => (
        <p key={path}>
          {path}: {text}
        </p>
      ))}
    </div>
  ) : null;
}
function Results({ workout }) {
  return (
    <>
      <section className="panel">
        <div className="row">
          <h2>{workout.name}</h2>
          <span className="badge">Buổi nội bộ</span>
        </div>
        <p className="muted">{formatDate(workout.startedAt)} · Giờ Việt Nam</p>
        <div className="stats">
          <div>
            <strong>{formatDuration(workout.recordedDurationSeconds)}</strong>
            <span>Thời lượng buổi</span>
          </div>
          <div>
            <strong>{workout.overview.exerciseEntryCount}</strong>
            <span>Lượt bài</span>
          </div>
          <div>
            <strong>{workout.overview.confirmedSetCount}</strong>
            <span>Hiệp thực hiện</span>
          </div>
        </div>
      </section>
      {workout.coachEnergy && <CoachEnergy energy={workout.coachEnergy} />}
      <h2>Kết quả từng bài</h2>
      {workout.items.map((i, index) => (
        <section className="panel" key={i.id || index}>
          <div className="row">
            <h3>
              {index + 1}. {i.exerciseNameSnapshot}
            </h3>
            <span className="muted">
              {i.measurementModeSnapshot === "CONTINUOUS_DURATION"
                ? "Liên tục"
                : i.sets.length + " hiệp"}
            </span>
          </div>
          {i.measurementModeSnapshot === "CONTINUOUS_DURATION" ? (
            <p className="result-row">
              Thời lượng hoạt động{" "}
              <strong>{formatDuration(i.continuousDurationSeconds)}</strong>
            </p>
          ) : (
            i.sets.map((s, si) => (
              <div key={s.id || si}>
              <div className="result-row">
                <span>
                  Hiệp {si + 1}
                  {s.endedEarly ? " · Kết thúc sớm" : ""}
                </span>
                <strong>
                  {i.measurementModeSnapshot === "REPS"
                    ? s.confirmedReps +
                      " lần" +
                      (s.recordedDurationSeconds
                        ? " · " + formatDuration(s.recordedDurationSeconds)
                        : "")
                    : formatDuration(s.recordedDurationSeconds)}
                </strong>
              </div>
              {s.analysis && <MotionResults analysis={s.analysis} confirmed={s.analysis.hold ? s.recordedDurationSeconds : s.confirmedReps} />}
              </div>
            ))
          )}
          {i.measurementModeSnapshot === "REPS" && (
            <p className="muted">
              Tổng lượt bài: {i.sets.reduce((n, s) => n + s.confirmedReps, 0)}{" "}
              lần
            </p>
          )}
          {i.notes && <p>{i.notes}</p>}
          {i.timer && <p className="muted">Đồng hồ gốc: {formatDuration(Math.ceil(i.timer.activeDurationMs/1000))} · Bạn xác nhận: {formatDuration(i.continuousDurationSeconds)}. Khoảng ghi {formatDate(i.timer.startedAt)} → {formatDate(i.timer.endedAt)}; thời gian tạm dừng đã loại khỏi đồng hồ gốc.</p>}
        </section>
      ))}
      {workout.notes && (
        <section className="panel">
          <h3>Ghi chú</h3>
          <p className="notes">{workout.notes}</p>
        </section>
      )}
    </>
  );
}

const coachNumber = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 1 });

function CoachEnergy({ energy }) {
  return <section className="panel coach-energy" aria-label="Kcal vận động ước tính">
    <h3>Kcal vận động ước tính</h3>
    {energy.status === "ESTIMATED" ? <>
      <strong>{coachNumber.format(energy.activeKcal)} kcal</strong>
      <p>{coachNumber.format(energy.observedMovementMs / 1000)} giây có dữ liệu tính · {coachNumber.format(energy.weightKg)} kg
        {energy.met != null && " · " + energy.met + " MET"}</p>
      <p className="muted">{energy.recordedSteps != null ?
        energy.measuredSteps + "/" + energy.recordedSteps + " bước có dữ liệu từ camera hoặc đồng hồ." :
        "Tính cho các hiệp camera, trên mức tiêu hao khi nghỉ."}</p>
    </> : <p>{energy.status === "MISSING_WEIGHT" ? "Chưa đủ dữ liệu để ước tính. Cần cân nặng trong hồ sơ." :
      "Chưa đủ dữ liệu để ước tính. Camera chưa quan sát đủ lần tập."}</p>}
  </section>;
}

const assessment = { MEETS_CRITERIA: "Đạt tiêu chí đã kiểm tra", NEEDS_ADJUSTMENT: "Cần điều chỉnh", INSUFFICIENT_DATA: "Chưa đủ dữ liệu đánh giá" };
const feedback = {
  SHALLOW_RANGE: "Biên độ còn nông", BODY_ALIGNMENT: "Kiểm tra đường vai–hông–cổ chân", FAST_REPETITION: "Động tác quá nhanh",
  OBSERVATION_GAP: "Quan sát chưa đủ ổn định", HIP_DROPPED: "Hông hạ dưới đường vai–cổ chân trong pha đẩy lên",
  HIP_RAISED: "Hông cao hơn đường vai–cổ chân trong pha đẩy lên", INCOMPLETE_EXTENSION: "Chưa trở về tư thế trên ở cuối lần",
};
function MotionResults({ analysis: a, confirmed }) {
  const label = a.algorithmVersion === "nm-motion-3" ? "HLV" : "Camera";
  return <details className="panel">
    <summary>{a.hold ? `${label}: giữ ${Math.floor(a.hold.qualifiedMs/1000)} giây · Bạn xác nhận ${confirmed} giây` : `${label}: máy đếm ${a.machineReps} · Bạn xác nhận ${confirmed} lần`}</summary>
    {a.hold ? <p>Thời gian hiệp {formatDuration(Math.ceil(a.activeDurationMs/1000))}; giữ đáp ứng tiêu chí {Math.floor(a.hold.qualifiedMs/1000)} giây; cần điều chỉnh {Math.floor(a.hold.needsAdjustmentMs/1000)} giây; chưa quan sát đủ {Math.floor(a.hold.unobservedMs/1000)} giây.</p> : <p>{a.meetsCriteriaReps} đạt tiêu chí đã kiểm tra · {a.needsAdjustmentReps} cần điều chỉnh · {a.unassessedReps} chưa đủ dữ liệu</p>}
    <p className="muted">{label === "HLV" ? "Đánh giá thử nghiệm theo biên độ, tư thế cuối lần và đường thân khi chống đẩy nhìn ngang." : "Đánh giá thử nghiệm theo biên độ quan sát được, nhịp và đường thân khi chống đẩy."}</p>
    <p>Quan sát rõ {a.observedFrames}/{a.totalFrames} khung hình · {a.observationGaps} lần gián đoạn.</p>
    {a.observationIssues && <p className="muted">Khung chưa dùng được: {Object.entries(a.observationIssues).map(([code,n]) => ({NO_PERSON:"chưa thấy người",MULTIPLE_PEOPLE:"nhiều người",MISSING_JOINTS:"thiếu điểm khớp",LOW_CONFIDENCE:"khớp chưa rõ",OUT_OF_FRAME:"ngoài khung",NEED_SIDE_VIEW:"góc máy chưa phù hợp",FRAME_GAP:"gián đoạn khung"}[code] || code) + " " + n).join("; ")}</p>}
    <ol>{a.repetitions.map(r => <li key={r.index}>{assessment[r.status]}{r.feedbackCodes.length ? ": " + r.feedbackCodes.map(c => feedback[c] || c).join("; ") : ""}</li>)}</ol>
    <p className="muted">Mô hình {a.modelId} · Thuật toán {a.algorithmVersion} · {formatDate(a.startedAt)} · Xử lý {a.meanInferenceMs.toFixed(1)} ms/khung</p>
  </details>;
}

export function App({ sharedSession = false, historyDate = "" } = {}) {
  const {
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
    filterInputs,
    setFilterInputs,
    applyFilters,
    openDay,
    saveServerDraft,
    openDraft,
    deleteServerDraft,
    editWorkout,
    deleteWorkout,
    retryPending,
    conflictReload,
  } = useWorkoutWorkspace({ sharedSession, historyDate });
  useEffect(() => {
    if (sharedSession && catalog.length && location.hash === "#new") {
      history.replaceState(history.state, "", location.pathname + location.search);
      start();
    }
  }, [sharedSession, catalog.length, start]);
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a
          className="brand"
          href="#"
          onClick={(e) => {
            e.preventDefault();
            navigate("history");
          }}
        >
          <span className="brand-mark">N</span>NutriMate
        </a>
        <p className="overline">Vận động</p>
        <nav>
          <button
            className={!draft && view.screen === "history" ? "active" : ""}
            onClick={() => navigate("history")}
          >
            Nhật ký vận động
          </button>
          <button
            disabled={!token || !catalog.length}
            className={draft ? "active" : ""}
            onClick={start}
          >
            Ghi buổi đã tập
          </button>
          <button
            className={!draft && view.screen === "drafts" ? "active" : ""}
            disabled={!token}
            onClick={() => navigate("drafts")}
          >
            Bản nháp
          </button>
          <button
            className={!draft && view.screen === "report" ? "active" : ""}
            disabled={!token}
            onClick={() => navigate("report")}
          >
            Tiến độ tuần
          </button>
          <button disabled={!token} className={!draft&&view.screen==="health"?"active":""} onClick={()=>navigate("health")}>Health Connect</button>
        </nav>
        <p className="sidebar-foot">
          Từng buổi nhỏ.
          <br />
          Một hành trình bền bỉ.
        </p>
      </aside>
      <main>
        {!sharedSession && <header className="topbar">
          <span>Không gian tập luyện</span>
          <span className="badge">
            {development ? "Môi trường phát triển" : "Nhật ký cá nhân"}
          </span>
        </header>}
        <div className="content">
          {development && !sharedSession && (
            <details className="dev-session" open={!token}>
              <summary>
                Phiên phát triển · chưa dùng đăng nhập chung của nhóm
              </summary>
              <div className="session-controls">
                <label>
                  Mã phiên thử nghiệm
                  <input
                    aria-label="Mã phiên thử nghiệm"
                    value={tokenInput}
                    onChange={(e) => setTokenInput(e.target.value)}
                    placeholder="dev-alice-token hoặc dev-bob-token"
                    autoComplete="off"
                    type="password"
                  />
                </label>
                <button
                  onClick={() => switchToken(tokenInput.trim())}
                  disabled={!tokenInput.trim() || busy}
                >
                  Dùng phiên
                </button>
                {token && (
                  <button onClick={() => switchToken("")} disabled={busy}>
                    Xóa phiên
                  </button>
                )}
              </div>
              <p className="muted">
                Chỉ dùng dữ liệu thử nghiệm. Hai mã mẫu được cấu hình ở backend
                phát triển.
              </p>
            </details>
          )}
          {!token ? (
            <section className="panel">
              <h1>Nhật ký vận động</h1>
              <p>
                {development
                  ? "Nhập mã phiên thử nghiệm phía trên để mở nhật ký."
                  : "Đăng nhập từ hệ thống chung để mở nhật ký vận động."}
              </p>
            </section>
          ) : (
            <>
              <ErrorMessage error={error} />
              {error?.code === "REVISION_CONFLICT" && (
                <button disabled={busy} onClick={conflictReload}>
                  Xem bản mới trên hệ thống
                </button>
              )}
              {localIssue && (
                <p className="error" role="alert">
                  Chưa giữ được nội dung trên máy. Hãy lưu nháp lên hệ thống
                  trước khi đóng trang.
                </p>
              )}
              {submission && !draft && (
                <button disabled={busy} onClick={retryPending}>
                  Thử lại thao tác đang chờ
                </button>
              )}
              {!draft && recovery && (
                <section className="panel">
                  <h2>Có nội dung đang dở trên máy</h2>
                  <p className="muted">
                    Được giữ riêng theo tài khoản này; phần chưa gửi chưa có
                    trên thiết bị khác.
                  </p>
                  <div className="row">
                    <button disabled={busy} onClick={restoreLocal}>
                      Khôi phục nội dung
                    </button>
                    <button disabled={busy} onClick={discardLocal}>
                      Bỏ nội dung trên máy
                    </button>
                  </div>
                </section>
              )}
              {notice && (
                <p className="success" role="status">
                  {notice}
                </p>
              )}
              {draft ? (
                picker ? (
                  <>
                    <button className="quiet" onClick={() => setPicker(false)}>
                      ← Về buổi đang nhập
                    </button>
                    <h1>Chọn bài tập</h1>
                    <label>
                      Tìm bài
                      <input
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Tên bài tập"
                      />
                    </label>
                    <div className="choices">
                      {catalog
                        .filter((e) =>
                          e.name
                            .toLocaleLowerCase("vi")
                            .includes(search.toLocaleLowerCase("vi")),
                        )
                        .map((e) => (
                          <button
                            className="choice"
                            key={e.id}
                            onClick={() => {
                              edit({
                                items: [
                                  ...draft.items,
                                  {
                                    exerciseTypeId: e.id,
                                    uiKey: crypto.randomUUID(),
                                    continuousSeconds: "",
                                    sets:
                                      e.measurementMode ===
                                      "CONTINUOUS_DURATION"
                                        ? []
                                        : [
                                            {
                                              reps: "",
                                              seconds: "",
                                              endedEarly: false,
                                            },
                                          ],
                                  },
                                ],
                              });
                              setPicker(false);
                              setSearch("");
                            }}
                          >
                            <strong>{e.name}</strong>
                            <span>
                              {e.measurementMode === "REPS"
                                ? "Theo số lần"
                                : e.measurementMode === "DURATION"
                                  ? "Theo giây / hiệp"
                                  : "Hoạt động liên tục"}
                            </span>
                            <small>{e.instructions}</small>
                          </button>
                        ))}
                    </div>
                  </>
                ) : review ? (
                  <>
                    <div className="page-title">
                      <h1>Kiểm tra trước khi lưu</h1>
                      <button
                        disabled={locked}
                        onClick={() => {
                          setReview(null);
                          setError(null);
                        }}
                      >
                        Chỉnh nội dung
                      </button>
                    </div>
                    <Results workout={review} />
                    {submission && (
                      <p role="status" className="muted">
                        Lần gửi chưa được xác nhận. Nội dung được giữ cố định;
                        thử lại sẽ xác minh đúng lần gửi này.
                      </p>
                    )}
                    <button className="primary" disabled={busy} onClick={save}>
                      {busy
                        ? "Đang xác nhận…"
                        : submission
                          ? "Thử lại đúng lần gửi"
                          : "Xác nhận lưu"}
                    </button>
                  </>
                ) : (
                  <>
                    <div className="page-title">
                      <div>
                        <h1>
                          {meta.editId
                            ? "Chỉnh sửa buổi tập"
                            : "Ghi buổi đã tập"}
                        </h1>
                        <p className="muted">
                          Nhập những gì bạn thực sự đã thực hiện.
                        </p>
                      </div>
                      <button
                        className="quiet"
                        onClick={() => navigate("history")}
                        disabled={busy}
                      >
                        Về nhật ký
                      </button>
                    </div>
                    <fieldset disabled={locked}>
                      <section className="panel">
                        <h2>Thông tin buổi tập</h2>
                        <div className="fields">
                          <label className="full">
                            Tên buổi · không bắt buộc
                            <input
                              maxLength="120"
                              value={draft.name}
                              onChange={(e) => edit({ name: e.target.value })}
                              placeholder="Ví dụ: Tập tại nhà"
                            />
                          </label>
                          <label>
                            Ngày tập
                            <DateField required
                              value={draft.date}
                              onChange={(e) => edit({ date: e.target.value })}
                            />
                          </label>
                          <label>
                            Giờ bắt đầu · UTC+7
                            <TimeField aria-label="Giờ bắt đầu"
                              value={draft.time}
                              onChange={(e) => edit({ time: e.target.value })}
                            />
                          </label>
                          <label>
                            Tổng thời lượng (phút)
                            <input
                              type="number"
                              min="0.1"
                              step="any"
                              value={draft.minutes}
                              onChange={(e) =>
                                edit({ minutes: e.target.value })
                              }
                            />
                          </label>
                          <label className="full">
                            Ghi chú
                            <textarea
                              maxLength="2000"
                              value={draft.notes}
                              onChange={(e) => edit({ notes: e.target.value })}
                            />
                          </label>
                        </div>
                      </section>
                      <div className="row">
                        <h2>Bài tập trong buổi</h2>
                        <span className="muted">
                          {draft.items.length} lượt bài
                        </span>
                      </div>
                      {draft.items.map((item, index) => {
                        const type = catalog.find(
                          (e) => e.id === item.exerciseTypeId,
                        );
                        return (
                          <section className="panel" key={item.uiKey || item.id || index}>
                            <div className="row">
                              <h3>
                                {index + 1}. {type.name}
                              </h3>
                              <button
                                className="quiet danger"
                                onClick={() =>
                                  edit({
                                    items: draft.items.filter(
                                      (_, j) => j !== index,
                                    ),
                                  })
                                }
                              >
                                Bỏ bài
                              </button>
                            </div>
                            {type.measurementMode === "CONTINUOUS_DURATION" ? (
                              <div><label>
                                Thời lượng hoạt động (giây)
                                <input
                                  type="number"
                                  min="1"
                                  step="1"
                                  value={item.continuousSeconds}
                                  onChange={(e) =>
                                    updateItem(index, {
                                      continuousSeconds: e.target.value,
                                    })
                                  }
                                />
                              </label><ActivityTimer item={item} code={type.code} token={token} meta={meta} disabled={locked} onChange={change=>updateItem(index,change)} /></div>
                            ) : (
                              <>
                                <div className="set-list">
                                  {item.sets.map((s, si) => (
                                    <div className="set-row" key={si}>
                                      <span>Hiệp {si + 1}</span>
                                      {type.measurementMode === "REPS" && (
                                        <label>
                                          Số lần
                                          <input
                                            type="number"
                                            min="0"
                                            step="1"
                                            value={s.reps}
                                            onChange={(e) =>
                                              updateSet(index, si, {
                                                reps: e.target.value,
                                              })
                                            }
                                          />
                                        </label>
                                      )}
                                      <label>
                                        {type.measurementMode === "REPS"
                                          ? "Giây · tùy chọn, bắt buộc nếu 0 lần"
                                          : "Thời lượng (giây)"}
                                        <input
                                          type="number"
                                          min="1"
                                          step="1"
                                          value={s.seconds}
                                          disabled={!!s.analysis && !s.analysis.hold}
                                          onChange={(e) =>
                                            updateSet(index, si, {
                                              seconds: e.target.value,
                                            })
                                          }
                                        />
                                      </label>
                                      <label className="checkbox">
                                        <input
                                          type="checkbox"
                                          checked={s.endedEarly}
                                          onChange={(e) =>
                                            updateSet(index, si, {
                                              endedEarly: e.target.checked,
                                            })
                                          }
                                        />
                                        Kết thúc sớm
                                      </label>
                                      <button
                                        className="quiet danger"
                                        aria-label={
                                          "Bỏ hiệp " +
                                          (si + 1) +
                                          " bài " +
                                          type.name
                                        }
                                        onClick={() =>
                                          updateItem(index, {
                                            sets: item.sets.filter(
                                              (_, j) => j !== si,
                                            ),
                                          })
                                        }
                                      >
                                        Bỏ hiệp
                                      </button>
                                    </div>
                                  ))}
                                </div>
                                <button
                                  disabled={item.sets.length >= 50}
                                  onClick={() =>
                                    updateItem(index, {
                                      sets: [
                                        ...item.sets,
                                        {
                                          reps: "",
                                          seconds: "",
                                          endedEarly: false,
                                        },
                                      ],
                                    })
                                  }
                                >
                                  + Thêm hiệp
                                </button>
                              </>
                            )}
                          </section>
                        );
                      })}
                      <button
                        disabled={draft.items.length >= 50}
                        onClick={() => {
                          setPicker(true);
                          setSearch("");
                        }}
                      >
                        + Thêm bài tập
                      </button>
                    </fieldset>
                    <div className="actions">
                      <span className="muted">
                        {meta.editId
                          ? "Đang sửa, chưa cập nhật buổi"
                          : meta.draftId
                            ? "Nháp hệ thống · phiên bản " + meta.draftRevision
                            : "Giữ trên máy · Chưa hoàn tất"}{" "}
                        · Giờ Việt Nam
                      </span>
                      {!meta.editId && (
                        <button disabled={locked} onClick={saveServerDraft}>
                          Lưu nháp lên hệ thống
                        </button>
                      )}
                      {submission?.kind === "draft-save" && (
                        <button disabled={busy} onClick={retryPending}>
                          Thử lại lưu nháp
                        </button>
                      )}
                      <button
                        className="primary"
                        disabled={locked}
                        onClick={showReview}
                      >
                        Xem tổng kết →
                      </button>
                    </div>
                  </>
                )
              ) : view.screen === "detail" ? (
                <>
                  <button className="quiet" onClick={() => navigate("history")}>
                    ← Nhật ký
                  </button>
                  {detail ? (
                    <>
                      <Results workout={detail} />
                      <div className="row">
                        {!detail.trainingSessionId && <button disabled={locked} onClick={editWorkout}>
                          Sửa buổi tập
                        </button>}
                        {sharedSession && detail.trainingSessionId && <a href={"/workout?session=" + encodeURIComponent(detail.trainingSessionId)}>Xem tổng kết giáo án</a>}
                        <button
                          className="danger"
                          disabled={locked}
                          onClick={deleteWorkout}
                        >
                          Xóa buổi tập
                        </button>
                      </div>
                    </>
                  ) : busy ? (
                    <p role="status">Đang tải chi tiết…</p>
                  ) : (
                    <button onClick={() => setView({ ...view })}>
                      Tải lại chi tiết
                    </button>
                  )}
                </>
              ) : view.screen === "drafts" ? (
                <>
                  <div className="page-title">
                    <div>
                      <h1>Bản nháp trên hệ thống</h1>
                      <p className="muted">
                        Mở trên Android/web. Chỉ buổi hoàn tất mới vào báo cáo.
                      </p>
                    </div>
                    <button
                      disabled={busy}
                      onClick={() => setView({ ...view })}
                    >
                      Làm mới
                    </button>
                  </div>
                  {busy && <p role="status">Đang tải bản nháp…</p>}
                  {!busy && !error && !savedDrafts.length && (
                    <p>Chưa có bản nháp đã lưu lên hệ thống.</p>
                  )}
                  {savedDrafts.map((d) => (
                    <section className="panel" key={d.id}>
                      <h2>{d.name}</h2>
                      <p className="muted">
                        Phiên bản {d.revision} · {formatDate(d.updatedAt)}
                      </p>
                      <div className="row">
                        <button
                          disabled={locked}
                          onClick={() => openDraft(d.id)}
                        >
                          Mở bản nháp
                        </button>
                        <button
                          className="danger"
                          disabled={locked}
                          onClick={() => deleteServerDraft(d)}
                        >
                          Xóa bản nháp
                        </button>
                      </div>
                    </section>
                  ))}
                </>
              ) : view.screen === "health" ? (<HealthConnectPanel key={token} token={token}/>) : view.screen === "report" ? (
                <>
                  <div className="page-title">
                    <div>
                      <h1>Tiến độ tuần</h1>
                      <p className="muted">
                        Buổi nội bộ đã hoàn tất · Giờ Việt Nam · Tuần từ thứ
                        Hai
                      </p>
                    </div>
                    <button
                      disabled={busy}
                      onClick={() => setView({ ...view })}
                    >
                      Làm mới
                    </button>
                  </div>
                  <label>
                    Chọn ngày trong tuần
                    <DateField required
                      value={week}
                      disabled={busy}
                      onChange={(e) => {
                        if (e.target.value) setWeek(mondayFor(e.target.value));
                      }}
                    />
                  </label>
                  {busy && <p role="status">Đang tải báo cáo…</p>}
                  <CombinedReport token={token} week={week} onInternalDay={openDay} onExternalDay={date=>{navigate("health");history.replaceState(null,"",`#/health?from=${date}&to=${date}`);}}/>
                  <h2>Chi tiết nguồn nội bộ</h2>
                  {report && (
                    <>
                      <section className="panel">
                        <h2>Tuần từ {report.weekStart}</h2>
                        <div className="stats">
                          <div>
                            <strong>{report.workoutCount}</strong>
                            <span>Buổi đã ghi</span>
                          </div>
                          <div>
                            <strong>
                              {formatDuration(report.recordedDurationSeconds)}
                            </strong>
                            <span>Thời lượng đã ghi</span>
                          </div>
                          <div>
                            <strong>{report.recordedDayCount}</strong>
                            <span>Ngày có bản ghi</span>
                          </div>
                        </div>
                      </section>
                      {report.days.map((d) => (
                        <section className="panel" key={d.date}>
                          <div className="row">
                            <h3>{d.date}</h3>
                            <span>
                              {d.workoutCount
                                ? d.workoutCount +
                                  " buổi · " +
                                  formatDuration(d.recordedDurationSeconds)
                                : "Chưa có dữ liệu ghi nhận"}
                            </span>
                          </div>
                          {d.workoutCount > 0 && (
                            <button onClick={() => openDay(d.date)}>
                              Xem các buổi ngày này
                            </button>
                          )}
                        </section>
                      ))}
                      <p className="muted">
                        Ngày chưa có bản ghi chưa đủ căn cứ kết luận bạn không
                        tập. Nháp và buổi đã xóa không được tính.
                      </p>
                    </>
                  )}
                </>
              ) : (
                <>
                  <div className="page-title">
                    <div>
                      <h1>Nhật ký vận động</h1>
                      <p className="muted">
                        Ghi lại từng buổi. Nhìn lại hành trình.
                      </p>
                    </div>
                    <button
                      className="primary"
                      disabled={busy || !catalog.length}
                      onClick={start}
                    >
                      + Ghi buổi đã tập
                    </button>
                  </div>
                  <div className="row">
                    <span className="muted">Mới nhất trước · Giờ Việt Nam</span>
                    <button
                      disabled={busy}
                      onClick={() => setView({ ...view })}
                    >
                      Làm mới
                    </button>
                  </div>
                  <section className="panel">
                    <h2>Lọc nhật ký</h2>
                    <div className="fields">
                      <label>
                        Từ ngày
                        <DateField
                          value={filterInputs.from}
                          onChange={(e) =>
                            setFilterInputs({
                              ...filterInputs,
                              from: e.target.value,
                            })
                          }
                        />
                      </label>
                      <label>
                        Đến ngày · bao gồm
                        <DateField
                          value={filterInputs.to}
                          onChange={(e) =>
                            setFilterInputs({
                              ...filterInputs,
                              to: e.target.value,
                            })
                          }
                        />
                      </label>
                      <label>
                        Tên buổi cần tìm
                        <input
                          maxLength="120"
                          value={filterInputs.q}
                          onChange={(e) =>
                            setFilterInputs({
                              ...filterInputs,
                              q: e.target.value,
                            })
                          }
                        />
                      </label>
                      <label>
                        Bài tập trong buổi
                        <ChoiceField aria-label="Bài tập"
                          value={filterInputs.exerciseTypeId}
                          onChange={(e) =>
                            setFilterInputs({
                              ...filterInputs,
                              exerciseTypeId: e.target.value,
                            })
                          }
                        >
                          <option value="">Tất cả bài tập</option>
                          {catalog.map((e) => (
                            <option key={e.id} value={e.id}>
                              {e.name}
                            </option>
                          ))}
                        </ChoiceField>
                      </label>
                    </div>
                    <button disabled={busy} onClick={applyFilters}>
                      Áp dụng bộ lọc
                    </button>
                  </section>
                  {!busy && !error && !rows.length && (
                    <section className="panel empty">
                      <h2>Chưa có buổi tập</h2>
                      <p>Bắt đầu bằng một buổi bạn đã tập.</p>
                    </section>
                  )}
                  {!!rows.length && (
                    <ul className="workout-list">
                      {rows.map((w) => (
                        <li key={w.id}>
                          <button onClick={() => navigate("detail", w.id)}>
                            <div>
                              <strong>{w.name}</strong>
                              <span>{formatDate(w.startedAt)}</span>
                              <span>{w.exerciseNames.join(" · ")}</span>
                            </div>
                            <div className="list-end">
                              <strong>
                                {formatDuration(w.recordedDurationSeconds)}
                              </strong>
                              <span>
                                {w.overview.confirmedSetCount
                                  ? w.overview.confirmedSetCount + " hiệp"
                                  : "Liên tục"}{" "}
                                →
                              </span>
                            </div>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  {busy && <p role="status">Đang tải nhật ký…</p>}
                  {nextCursor && (
                    <button disabled={busy} onClick={loadMore}>
                      Tải thêm buổi
                    </button>
                  )}
                </>
              )}
            </>
          )}
        </div>
      </main>
    </div>
  );
}
