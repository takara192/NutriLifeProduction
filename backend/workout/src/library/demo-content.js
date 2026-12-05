import { goals, levels } from "./rules.js";

const groupName = { BEGINNER: "Beginner", MEDIUM: "Medium", ADVANCED: "Advanced" };
const goalName = { FAT_LOSS: "Giảm mỡ", STRENGTH: "Tăng sức mạnh", FLEXIBILITY: "Dẻo dai" };

export function demoExercises(media) {
  const warm = "WARMUP", main = "MAIN", cool = "COOLDOWN";
  function exercise(code, name, category, muscles, variants) {
    return {
      code, name, category, muscles, active: true,
      variants: variants.map((variant, i) => {
        const mp4 = variant.clips.map(key => {
          const result = media[key];
          if (!result) throw new Error("Missing demo clip: " + key);
          return result;
        });
        const measurement = variant.hold || category !== main ? "SECONDS" : "REPS";
        return {
          code: variant.code, name: variant.name, active: true, difficulty: i + 1, measurement,
          equipment: variant.equipment ?? "", instructions: variant.instructions, commonMistakes: variant.mistakes,
          aiPlanned: category === main, cameraAngle: category === main ? variant.angle ?? "SIDE" : null,
          counting: variant.perSide ? "PER_SIDE" : "TOTAL",
          tempoSeconds: measurement === "REPS" ? variant.tempo ?? 3 : null,
          met: category === cool ? 2.3 : category === warm ? 2.8 : variant.met ?? 3.8,
          media: mp4,
        };
      }),
    };
  }
  function v(code, name, clips, instructions, mistakes, options = {}) {
    return { code, name, clips, instructions, mistakes, ...options };
  }
  return [
    exercise("neck_shoulders", "Xoay cổ, vai", warm, "Cổ và vai", [
      v("gentle", "Xoay cổ, vai nhẹ", ["neck", "shoulder_roll"], "Xoay đầu nhẹ sang từng bên, trở về giữa. Sau đó cuộn vai chậm theo hai chiều.", "Nhấc vai khi xoay đầu, xoay cổ giật hoặc cố vượt biên độ."),
    ]),
    exercise("hip_circles", "Xoay hông", warm, "Hông và thân giữa", [
      v("standard", "Xoay hông đứng", ["hip_circles"], "Đứng vững, tay chống hông. Vẽ vòng tròn nhỏ bằng hông rồi đổi chiều.", "Dịch toàn bộ thân người quá nhanh."),
    ]),
    exercise("arm_swings", "Vung tay", warm, "Vai và ngực", [
      v("standard", "Vung tay trước ngực", ["arm_swings"], "Vung tay mở sang hai bên rồi đưa nhẹ qua trước ngực, thay đổi tay ở phía trên.", "Giật tay hoặc nhún vai."),
    ]),
    exercise("high_knees", "Nâng gối tại chỗ", warm, "Hông, đùi trước", [
      v("march", "Nâng gối luân phiên", ["high_knees"], "Nâng từng gối luân phiên, giữ thân thẳng và tiếp đất nhẹ.", "Ngả lưng hoặc dồn lực khi đặt chân."),
    ]),
    exercise("squat", "Squat", main, "Đùi trước, mông", [
      v("chair", "Squat ghế", ["squat_chair"], "Đặt ghế vững phía sau. Đẩy hông ra sau, chạm nhẹ mặt ghế rồi đứng lên.", "Thả rơi xuống ghế hoặc để gối đổ vào trong.", { equipment: "Ghế vững" }),
      v("standard", "Squat thường", ["squat"], "Đẩy hông ra sau và hạ người trong tầm kiểm soát, sau đó đứng lên.", "Nhấc gót chân hoặc để gối đổ vào trong."),
      v("jump", "Jump squat", ["squat_jump"], "Từ squat, bật nhẹ lên và tiếp đất mềm với gối hơi chùng.", "Đáp chân cứng hoặc mất thăng bằng.", { tempo: 2, met: 7.5 }),
    ]),
    exercise("push_up", "Chống đẩy", main, "Ngực, vai, tay sau", [
      v("wall", "Chống đẩy tường", ["push_wall"], "Đặt tay lên tường ngang vai. Giữ thân thẳng, gập khuỷu đưa ngực gần tường rồi đẩy ra.", "Ưỡn lưng hoặc nhún vai.", { equipment: "Tường chắc" }),
      v("knees", "Chống đẩy gối", ["push_knees"], "Chống hai tay và hai gối. Giữ thân thẳng từ vai tới gối trong khi hạ và đẩy.", "Gập hông hoặc xòe khuỷu quá rộng."),
      v("standard", "Chống đẩy chuẩn", ["push_up"], "Chống tay và mũi chân, giữ vai, hông và gót trên cùng đường khi hạ và đẩy.", "Võng lưng hoặc rướn cổ."),
      v("decline", "Chống đẩy kê chân", ["push_decline"], "Đặt chân lên bệ thấp vững. Giữ thân ổn định, hạ ngực có kiểm soát rồi đẩy lên.", "Dùng bệ dễ trượt hoặc để hông võng.", { equipment: "Bệ thấp chắc chắn" }),
    ]),
    exercise("plank", "Plank", main, "Bụng, vai", [
      v("knees", "Plank gối", ["plank_knees"], "Tì cẳng tay và đầu gối, giữ đường thẳng từ đầu tới gối, thở đều.", "Nín thở hoặc để hông võng.", { hold: true }),
      v("standard", "Plank chuẩn", ["plank"], "Tì cẳng tay và mũi chân, khuỷu dưới vai. Giữ thân ổn định và thở đều.", "Nâng hông quá cao hoặc thả lưng.", { hold: true }),
    ]),
    exercise("lunge", "Lunge", main, "Đùi trước, mông", [
      v("supported", "Lunge giữ ghế", ["lunge_supported"], "Vịn nhẹ ghế vững, đặt chân trước và sau, hạ người rồi trở về. Đổi bên sau mỗi lượt.", "Dồn trọng lượng vào tay hoặc để gối trước đổ vào trong.", { equipment: "Ghế vững", perSide: true }),
      v("reverse", "Lunge lùi", ["lunge_reverse"], "Bước một chân lùi, gập hai gối và đẩy qua chân trước để trở về. Đổi bên.", "Bước quá hẹp hoặc lệch hông."),
      v("forward", "Lunge bước tới", ["lunge_forward"], "Bước một chân tới, hạ người có kiểm soát rồi đẩy qua chân trước để trở về.", "Dậm chân mạnh hoặc lao thân về trước."),
    ]),
    exercise("glute_bridge", "Nâng hông", main, "Mông, đùi sau", [
      v("double", "Nâng hông hai chân", ["bridge"], "Nằm ngửa co gối, ép bàn chân xuống để nâng hông rồi hạ chậm.", "Ưỡn lưng để nâng cao hơn.", { tempo: 4 }),
      v("single", "Nâng hông một chân", ["bridge_single"], "Giữ một chân trên sàn, nâng hông mà không xoay khung chậu. Đổi bên sau mỗi lượt.", "Để hông nghiêng sang bên.", { perSide: true, tempo: 4 }),
    ]),
    exercise("jumping_jack", "Jumping jack", main, "Toàn thân", [
      v("step", "Step jack", ["step_jack"], "Bước ngang một chân đồng thời mở tay, trở về giữa rồi đổi bên.", "Bước quá rộng hoặc nâng vai.", { angle: "FRONT", tempo: 2, met: 4 }),
      v("jump", "Jumping jack chuẩn", ["jumping_jack"], "Bật hai chân mở trong khi đưa tay lên, rồi trở về tư thế ban đầu.", "Tiếp đất cứng hoặc mất nhịp.", { angle: "FRONT", tempo: 2, met: 7.5 }),
    ]),
    exercise("mountain_climber", "Leo núi", main, "Thân giữa, vai, hông", [
      v("slow", "Leo núi chậm", ["climber"], "Từ tư thế chống tay cao, đưa một gối về trước rồi trả chân, luân phiên hai bên.", "Đẩy hông quá cao hoặc dồn hết trọng lượng ra sau.", { tempo: 2, met: 4 }),
      v("fast", "Leo núi nhanh", ["climber_fast"], "Luân phiên kéo gối nhanh hơn trong khi giữ vai và hông ổn định.", "Đổi chân nhanh đến mức mặt lưng và hông mất kiểm soát.", { tempo: 1, met: 7.5 }),
    ]),
    exercise("crunch", "Gập bụng", main, "Bụng", [
      v("crunch", "Crunch", ["crunch"], "Nằm ngửa co gối, cuộn ngực để nâng bả vai khỏi sàn rồi hạ từ từ.", "Kéo đầu bằng tay hoặc giật người."),
      v("sit_up", "Sit-up", ["sit_up"], "Từ tư thế nằm co gối, nâng thân có kiểm soát rồi từ từ hạ xuống.", "Lấy đà bằng tay hoặc thả lưng nhanh.", { tempo: 4 }),
    ]),
    exercise("hamstring", "Giãn đùi sau", cool, "Đùi sau", [
      v("standing", "Giãn đùi sau", ["hamstring"], "Đưa một chân hơi ra trước, gập nhẹ từ hông đến khi căng vừa ở đùi sau rồi đổi bên.", "Cố ép gối hoặc cúi gập lưng.", { perSide: true }),
    ]),
    exercise("chest_shoulders", "Giãn ngực, vai", cool, "Ngực và vai", [
      v("gentle", "Giãn ngực, vai nhẹ", ["chest", "shoulder"], "Mở tay để giãn ngực nhẹ. Sau đó đưa một tay qua trước ngực và đổi bên.", "Kéo mạnh tay hoặc nhún vai."),
    ]),
    exercise("child_pose", "Tư thế em bé", cool, "Lưng, hông và vai", [
      v("standard", "Tư thế em bé", ["child_pose"], "Từ tư thế quỳ chống tay, đưa hông về gót trong tầm thoải mái, duỗi tay và thở chậm.", "Cố ép hông chạm gót khi đầu gối khó chịu."),
    ]),
  ];
}

export function demoPrograms() {
  const item = (exerciseCode, variantCode, sets, target, restSeconds) => ({ exerciseCode, variantCode, sets, target, restSeconds });
  return levels.flatMap((level, rank) => goals.map(goal => {
    const squat = ["chair", "standard", goal === "FAT_LOSS" ? "jump" : "standard"][rank];
    const push = ["wall", "knees", "standard"][rank];
    const plank = rank === 0 ? "knees" : "standard";
    const lunge = ["supported", "reverse", "forward"][rank];
    const bridge = rank === 2 ? "single" : "double";
    const jack = rank === 0 ? "step" : "jump";
    const climber = rank === 2 ? "fast" : "slow";
    const main = {
      lower: [["squat", squat], ["lunge", lunge], ["glute_bridge", bridge]],
      upper: [["push_up", push], ["plank", plank], ["crunch", rank === 2 ? "sit_up" : "crunch"]],
      cardio: [["jumping_jack", jack], ["mountain_climber", climber]],
    };
    const widths = { FAT_LOSS: 25, STRENGTH: 55, FLEXIBILITY: 40 };
    const warmup = (mobility, section) => [
      item("neck_shoulders", "gentle", 1, mobility ? 40 : 25, 0),
      item("hip_circles", "standard", 1, mobility ? 45 : 30, 0),
      item("arm_swings", "standard", 1, mobility ? 45 : 30, 0),
      ...(section === "UPPER" ? [] : [item("high_knees", "march", 1, mobility ? 45 : 35, 0)]),
    ];
    const cooldown = (mobility) => [
      item("hamstring", "standing", 1, mobility ? 30 : 20, 0),
      item("chest_shoulders", "gentle", 1, mobility ? 45 : 30, 0),
      item("child_pose", "standard", 1, mobility ? 45 : 30, 0),
    ];
    function session(section, week, position) {
      const flex = goal === "FLEXIBILITY";
      const lower = main.lower;
      const upper = main.upper;
      const cardio = goal === "FAT_LOSS" ? [main.cardio[position % 2]] : [];
      const full = section === "UPPER" ? [...upper, ...cardio] : section === "LOWER" ? [...lower, ...cardio] :
        [lower[position % 3], upper[position % 2], lower[(position + 1) % 3], upper[2], ...cardio];
      const increase = Math.min(2, week);
      const make = (entries, short) => {
        const sets = short ? 2 : 3 + rank + (goal === "STRENGTH" && week > 0 ? 1 : 0);
        const circuit = goal === "FAT_LOSS";
        const prescribed = entries.map(([code, variant]) => {
          let target = 7 + rank * 2 + increase;
          if (code === "plank") target = (flex ? 20 : 15) + rank * 7 + increase * 4;
          if (code === "jumping_jack" || code === "mountain_climber") target = 12 + rank * 4 + increase * 2;
          if ((code === "lunge" && variant === "supported") || (code === "glute_bridge" && variant === "single")) {
            target = Math.ceil(target / 2);
          }
          return item(code, variant, circuit ? 1 : sets, target, short ? 40 : widths[goal]);
        });
        return circuit ? Array.from({ length: sets }, () => prescribed).flat() : prescribed;
      };
      return {
        title: (section === "UPPER" ? "Thân trên" : section === "LOWER" ? "Thân dưới" : "Toàn thân") + " · " + (position + 1),
        minutes: [15, 20, 30][rank],
        full: [...warmup(flex, section), ...make(full, false), ...cooldown(flex)],
        short: [...warmup(true, section).slice(0, 3), ...make(full.slice(0, 3), true), ...cooldown(true)],
      };
    }
    const weeks = Array.from({ length: 4 }, (_, week) => ({
      fullBody: Array.from({ length: week === 3 ? 2 : 3 }, (_, i) => session("FULL", week, i)),
      split: Array.from({ length: week === 3 ? 4 : 5 }, (_, i) => session(i % 2 ? "LOWER" : "UPPER", week, i)),
    }));
    const assessmentMain = goal === "FAT_LOSS" ? item("jumping_jack", jack, 1, 16 + rank * 8, 30) :
      goal === "STRENGTH" ? item("push_up", push, 1, 8 + rank * 3, 45) :
        item("glute_bridge", bridge, 1, rank === 2 ? 8 : 10, 25);
    const assessment = {
      title: "Buổi kiểm tra cuối chương trình", minutes: 10, short: [],
      full: [
        ...warmup(false, "FULL").slice(0, 2),
        item("squat", squat, 1, 8 + rank * 3, 30),
        assessmentMain,
        item("plank", plank, 1, 15 + rank * 10 + (goal === "FLEXIBILITY" ? 10 : 0), 25),
        ...cooldown(false).slice(0, 2),
      ],
    };
    return { level, goal, content: { title: groupName[level] + " · " + goalName[goal], weeks, assessment } };
  }));
}
