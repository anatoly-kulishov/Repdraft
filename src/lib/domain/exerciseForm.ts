/**
 * Rep and form check from 2D pose landmarks. Pure math + phase machine: the
 * camera/MediaPipe layer in `/lab/camera` only feeds joint angles in.
 *
 * All rep exercises share one shape: the tracked joint starts open (high
 * angle), bends past `startDeg`, has to reach `goodDeg` for the rep to count,
 * and returns open past `standDeg`.
 */

export const WARN_LEAN_DEG = 45;
export const WARN_LINE_DEG = 160;
/** Elbow drop below the shoulder, as a fraction of shoulder-hip length (overhead press). */
export const WARN_ELBOW_DROP = 0.12;
/** Torso swing during a curl, degrees off the standing baseline. */
export const WARN_SWING_DEG = 15;
/** Left-right elbow angle gap in a press, degrees. */
export const WARN_ASYMMETRY_DEG = 25;
/** Inward knee travel in a squat (front view), fraction of shoulder width. */
export const WARN_KNEE_CAVE = 0.15;
/** Nose offset from the shoulder-hip line, fraction of torso length (side view). */
export const WARN_HEAD_FORWARD = 0.45;
/** Knee-ankle-toe bend beyond 90° that means the heel lifted off the floor (side view). */
export const WARN_HEEL_LIFT_DEG = 40;
/** Shoulder height difference in a front view, fraction of shoulder width. */
export const WARN_SHOULDERS_TILT = 0.12;
/** Wrist bent off the forearm line, degrees (elbow-wrist-hand). */
export const WARN_WRIST_BEND_DEG = 35;
/** Elbow locked straight at the top of a press, degrees (shoulder-elbow-wrist). */
export const WARN_ELBOW_LOCK_DEG = 155;

export type Point = { x: number; y: number };

export type ExerciseId =
	| 'squat'
	| 'pushup'
	| 'curl'
	| 'press'
	| 'frontRaise'
	| 'lateralRaise'
	| 'hip'
	| 'bridge'
	| 'crunch'
	| 'calf'
	| 'plank';

/**
 * `direction` is the direction of the working rep:
 * - `bend` (default): joint folds from a high open angle down to `goodDeg`, like a squat knee.
 * - `extend`: joint opens from a low angle up to `goodDeg`, like a front raise or hip bridge.
 */
export type FormMachine = {
	goodDeg: number;
	startDeg: number;
	standDeg: number;
	direction?: 'bend' | 'extend';
	/** Hold exercises (plank): no reps, time accrues while the form is clean. */
	hold?: boolean;
};

export const FORM_MACHINES: Record<ExerciseId, FormMachine> = {
	squat: { goodDeg: 100, startDeg: 150, standDeg: 160 },
	pushup: { goodDeg: 90, startDeg: 140, standDeg: 155 },
	curl: { goodDeg: 70, startDeg: 115, standDeg: 145 },
	press: { goodDeg: 90, startDeg: 140, standDeg: 155 },
	frontRaise: { goodDeg: 80, startDeg: 30, standDeg: 20, direction: 'extend' },
	lateralRaise: { goodDeg: 80, startDeg: 30, standDeg: 20, direction: 'extend' },
	hip: { goodDeg: 100, startDeg: 150, standDeg: 160 },
	bridge: { goodDeg: 155, startDeg: 120, standDeg: 110, direction: 'extend' },
	crunch: { goodDeg: 75, startDeg: 105, standDeg: 115 },
	calf: { goodDeg: 120, startDeg: 105, standDeg: 95, direction: 'extend' },
	plank: { goodDeg: 160, startDeg: 160, standDeg: 150, hold: true }
};

/** Typical fully-open angle per exercise for a 2D pose; calibration shifts thresholds off it. */
const NOMINAL_OPEN: Record<ExerciseId, number> = {
	squat: 175,
	pushup: 168,
	curl: 168,
	press: 168,
	frontRaise: 10,
	lateralRaise: 10,
	hip: 172,
	bridge: 90,
	crunch: 115,
	calf: 90,
	plank: 180
};

/**
 * Per-person open-angle calibration: a user whose resting joint angle differs
 * from the nominal one gets start/stand thresholds shifted by the same amount
 * (clamped to ±15°), so a less flexible or taller lifter still starts and
 * finishes reps at their own range. `goodDeg` never shifts.
 */
export function calibratedMachine(id: ExerciseId, openAngle: number | null): FormMachine {
	const machine = FORM_MACHINES[id];
	if (openAngle === null) return machine;
	const shift = Math.max(-15, Math.min(15, openAngle - NOMINAL_OPEN[id]));
	return {
		...machine,
		startDeg: machine.startDeg + shift,
		standDeg: machine.standDeg + shift
	};
}

export type FormPhase = 'open' | 'close';
export type FormWarn =
	| 'lean'
	| 'sag'
	| 'pike'
	| 'elbowLow'
	| 'swing'
	| 'kneeCave'
	| 'asym'
	| 'grip'
	| 'headForward'
	| 'heelLift'
	| 'unevenShoulders'
	| 'wristBend'
	| 'elbowLock';
export type FormHint = 'ready' | 'go' | 'good' | FormWarn;
export type FormFlash = 'rep' | 'missed' | null;
export type FormState = { phase: FormPhase; extreme: number; reps: number };
export type FormStep = FormState & { hint: FormHint; flash: FormFlash };

export function emptyFormState(): FormState {
	return { phase: 'open', extreme: 180, reps: 0 };
}

/** 0..1 progress toward `goodDeg` for the depth bar; direction-aware. */
export function depthProgress(machine: FormMachine, angleDeg: number): number {
	const span = machine.direction === 'extend'
		? machine.goodDeg - machine.standDeg
		: machine.standDeg - machine.goodDeg;
	if (span <= 0) return 0;
	const value = machine.direction === 'extend'
		? (angleDeg - machine.standDeg) / span
		: (machine.standDeg - angleDeg) / span;
	return Math.max(0, Math.min(1, value));
}

/** Angle at `b` in degrees, 0..180. Degenerate points read as a straight joint. */
export function jointAngleDeg(a: Point, b: Point, c: Point): number {
	const ux = a.x - b.x;
	const uy = a.y - b.y;
	const vx = c.x - b.x;
	const vy = c.y - b.y;
	const m = Math.hypot(ux, uy) * Math.hypot(vx, vy);
	if (m === 0) return 180;
	const cos = Math.max(-1, Math.min(1, (ux * vx + uy * vy) / m));
	return (Math.acos(cos) * 180) / Math.PI;
}

/** Torso lean from vertical in degrees. Image y grows downward. */
export function torsoLeanDeg(shoulder: Point, hip: Point): number {
	return Math.abs((Math.atan2(shoulder.x - hip.x, hip.y - shoulder.y) * 180) / Math.PI);
}

/** Median of recent angles: kills 1-frame pose jitter around thresholds. */
export function median(values: readonly number[]): number {
	if (values.length === 0) return 0;
	const sorted = [...values].sort((a, b) => a - b);
	const mid = sorted.length >> 1;
	return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Signed vertical offset of the hip from the shoulder-ankle line, as a fraction
 * of body-line length. Positive = hips sag toward the floor, negative = pike.
 * Image y grows downward.
 */
export function hipOffset(shoulder: Point, hip: Point, ankle: Point): number {
	const dx = ankle.x - shoulder.x;
	const len = Math.hypot(dx, ankle.y - shoulder.y);
	if (len === 0 || Math.abs(dx) < 1e-6) return 0;
	const lineY = shoulder.y + ((ankle.y - shoulder.y) * (hip.x - shoulder.x)) / dx;
	return (hip.y - lineY) / len;
}

/** Positive when the elbow sits below the shoulder, as a fraction of shoulder-hip length. */
export function elbowBelowRatio(shoulder: Point, elbow: Point, hip: Point): number {
	const len = Math.hypot(hip.x - shoulder.x, hip.y - shoulder.y);
	if (len === 0) return 0;
	return (elbow.y - shoulder.y) / len;
}

/** Wrist bent off the straight elbow-wrist-hand line, degrees. 0 = neutral wrist. */
export function wristBendDeg(elbow: Point, wrist: Point, hand: Point): number {
	return Math.max(0, 180 - jointAngleDeg(elbow, wrist, hand));
}

/** Knee-ankle-toe bend beyond a flat-foot right angle, degrees. 0 = heel down. */
export function heelLiftDeg(knee: Point, ankle: Point, toe: Point): number {
	return Math.max(0, jointAngleDeg(knee, ankle, toe) - 90);
}

/** Nose offset from the shoulder-hip line, as a fraction of torso length (side view). */
export function headForwardRatio(nose: Point, shoulder: Point, hip: Point): number {
	const dx = hip.x - shoulder.x;
	const dy = hip.y - shoulder.y;
	const len = Math.hypot(dx, dy);
	if (len === 0) return 0;
	const cross = Math.abs((nose.x - shoulder.x) * dy - (nose.y - shoulder.y) * dx);
	return cross / (len * len);
}

/** Inward knee travel relative to the ankle, as a fraction of shoulder width. Positive = caving in. */
export function kneeCaveOffset(knee: Point, ankle: Point, centerX: number, shoulderWidth: number): number {
	if (shoulderWidth <= 0) return 0;
	const side = Math.sign(centerX - ankle.x);
	return ((knee.x - ankle.x) * side) / shoulderWidth;
}

/**
 * One frame of the rep machine. `warn` is a form fault (lean, sagging body);
 * it only changes the hint while the rep is still in progress, and it wins
 * over "good depth" so a bad rep never reads as a clean one.
 */
export function stepForm(
	state: FormState,
	machine: FormMachine,
	angleDeg: number,
	warn: FormWarn | null
): FormStep {
	let { phase, extreme, reps } = state;
	let flash: FormFlash = null;
	let hint: FormHint = 'ready';
	const extend = machine.direction === 'extend';

	if (phase === 'open' && (extend ? angleDeg > machine.startDeg : angleDeg < machine.startDeg)) {
		phase = 'close';
		extreme = angleDeg;
	}
	if (phase === 'close') {
		extreme = extend ? Math.max(extreme, angleDeg) : Math.min(extreme, angleDeg);
		const finished = extend ? angleDeg < machine.standDeg : angleDeg > machine.standDeg;
		const reached = extend ? extreme >= machine.goodDeg : extreme <= machine.goodDeg;
		if (finished) {
			if (reached) {
				reps += 1;
				flash = 'rep';
			} else {
				flash = 'missed';
			}
			phase = 'open';
			extreme = extend ? 0 : 180;
		} else if (warn) {
			hint = warn;
		} else if (reached) {
			hint = 'good';
		} else {
			hint = 'go';
		}
	}

	return { phase, extreme, reps, hint, flash };
}

/** Map an exercise title (ru/en catalog) to the closest camera-check machine. */
export function formExerciseForTitle(title: string): ExerciseId | null {
	const t = title.toLowerCase();
	if (/присед|squat|выпад|lunge|жим ногами|leg press|разгибани[ея] ног|leg extension|сгибани[ея] ног|leg curl|зашагиван|step[- ]?up/.test(t)) {
		return 'squat';
	}
	if (/отжим|push[- ]?up/.test(t)) return 'pushup';
	if (/станов|румынск|deadlift|good morning|гиперэкстенз|hyperext|разгибани[ея] спины|back extension|подъ[её]м.*(ног|колен)|leg raise|knee raise/.test(t)) {
		return 'hip';
	}
	if (/мост|ягодичн|bridge|hip thrust|glute/.test(t)) return 'bridge';
	if (/планк|plank/.test(t)) return 'plank';
	if (/носк|calf|голеностоп|ankle/.test(t)) return 'calf';
	if (/подъ[её]м.*(перед|вверх)|front raise/.test(t)) return 'frontRaise';
	if (/махи|разводк|сведени|через стороны|в сторон|lateral raise|side raise|flye?\b/.test(t)) {
		return 'lateralRaise';
	}
	if (/бицепс|curl|сгибани[ея].*рук|подтягиван|pull[- ]?up|тяга|row|pull[- ]?down|пуловер|pullover/.test(t)) {
		return 'curl';
	}
	if (/жим|press|брусь|dip|трицепс|triceps|разгибани[ея].*рук|французск/.test(t)) return 'press';
	if (/скручиван|кранч|crunch|складк|v[- ]?up|v[- ]?складк|велосипедн/.test(t)) return 'crunch';
	return null;
}

export function runExerciseFormSelfCheck(): void {
	const p = (x: number, y: number): Point => ({ x, y });
	if (Math.round(jointAngleDeg(p(0, -1), p(0, 0), p(1, 0))) !== 90) {
		throw new Error('exerciseForm: right angle');
	}
	if (Math.round(jointAngleDeg(p(0, 0), p(0, 0), p(1, 0))) !== 180) {
		throw new Error('exerciseForm: degenerate joint');
	}
	if (Math.round(torsoLeanDeg(p(0, -1), p(0, 0))) !== 0) {
		throw new Error('exerciseForm: upright lean');
	}
	if (Math.round(torsoLeanDeg(p(1, -1), p(0, 0))) !== 45) {
		throw new Error('exerciseForm: 45deg lean');
	}

	const squat = FORM_MACHINES.squat;
	let state = emptyFormState();
	const step = (angle: number, warn: FormWarn | null = null, machine = squat) => {
		const next = stepForm(state, machine, angle, warn);
		state = { phase: next.phase, extreme: next.extreme, reps: next.reps };
		return next;
	};

	if (step(170).hint !== 'ready') throw new Error('exerciseForm: standing hint');
	if (step(140).hint !== 'go') throw new Error('exerciseForm: descent starts');
	if (step(95).hint !== 'good') throw new Error('exerciseForm: good depth hint');
	const rep = step(170);
	if (rep.flash !== 'rep' || rep.reps !== 1) throw new Error('exerciseForm: deep rep counts');

	step(140);
	const shallow = step(170);
	if (shallow.flash !== 'missed' || shallow.reps !== 1) {
		throw new Error('exerciseForm: shallow rep rejected');
	}
	if (step(130, 'lean').hint !== 'lean') throw new Error('exerciseForm: warn hint');
	if (step(120, 'sag').hint !== 'sag') throw new Error('exerciseForm: warn kind passes through');

	// Hysteresis: jitter around startDeg must not open a second descent mid-rep.
	step(145);
	if (step(155).hint !== 'go') throw new Error('exerciseForm: close phase holds');

	// Same machine shape for other joints, just different thresholds.
	const curl = FORM_MACHINES.curl;
	state = emptyFormState();
	step(170, null, curl);
	if (step(110, null, curl).hint !== 'go') throw new Error('exerciseForm: curl bend');
	if (step(60, null, curl).hint !== 'good') throw new Error('exerciseForm: curl peak');
	if (step(150, null, curl).reps !== 1) throw new Error('exerciseForm: curl rep counts');

	state = emptyFormState();
	step(170, null, curl);
	if (step(100, null, curl).hint !== 'go') throw new Error('exerciseForm: curl partial hint');
	if (step(150, null, curl).flash !== 'missed') {
		throw new Error('exerciseForm: curl partial rejected');
	}

	if (state.reps !== 0) throw new Error('exerciseForm: no phantom reps');

	// Press: elbow warning wins over "good depth" so a low-elbow rep is not praised.
	const press = FORM_MACHINES.press;
	state = emptyFormState();
	step(170, null, press);
	step(140, null, press);
	if (step(85, 'elbowLow', press).hint !== 'elbowLow') {
		throw new Error('exerciseForm: elbow warn beats good depth');
	}
	if (step(170, null, press).reps !== 1) throw new Error('exerciseForm: press rep counts');

	if (Math.round(elbowBelowRatio(p(0, 0), p(3, 10), p(0, 100)) * 100) !== 10) {
		throw new Error('exerciseForm: elbow below shoulder');
	}
	if (elbowBelowRatio(p(0, 0), p(3, -10), p(0, 100)) >= 0) {
		throw new Error('exerciseForm: elbow above shoulder');
	}

	// Knee cave: mirrored legs must both read as inward travel.
	if (Math.abs(kneeCaveOffset(p(10, 0), p(0, 0), 50, 100) - 0.1) > 1e-9) {
		throw new Error('exerciseForm: left knee cave');
	}
	if (Math.abs(kneeCaveOffset(p(90, 0), p(100, 0), 50, 100) - 0.1) > 1e-9) {
		throw new Error('exerciseForm: right knee cave');
	}
	if (kneeCaveOffset(p(-5, 0), p(0, 0), 50, 100) !== -0.05) {
		throw new Error('exerciseForm: knee outside ankle');
	}

	// Head forward: nose off the shoulder-hip line, scaled by torso length.
	if (Math.abs(headForwardRatio(p(20, 0), p(0, 0), p(0, 100)) - 0.2) > 1e-9) {
		throw new Error('exerciseForm: head forward ratio');
	}
	if (headForwardRatio(p(0, 20), p(0, 0), p(0, 100)) !== 0) {
		throw new Error('exerciseForm: neutral head');
	}

	// Wrist bend: straight line is neutral, a hand folded off the forearm is not.
	if (wristBendDeg(p(0, 0), p(0, 10), p(0, 20)) !== 0) {
		throw new Error('exerciseForm: neutral wrist');
	}
	if (Math.abs(wristBendDeg(p(0, 0), p(0, 10), p(10, 20)) - 45) > 1e-6) {
		throw new Error('exerciseForm: bent wrist');
	}

	// Heel lift: flat foot is 90° at the ankle, raised heel opens the angle.
	if (heelLiftDeg(p(0, 0), p(0, 10), p(10, 10)) !== 0) {
		throw new Error('exerciseForm: flat foot');
	}
	if (Math.abs(heelLiftDeg(p(0, 0), p(0, 10), p(10, 20)) - 45) > 1e-6) {
		throw new Error('exerciseForm: lifted heel');
	}

	// Extend machines: front raise and hip bridge start low and open up.
	const raise = FORM_MACHINES.frontRaise;
	state = emptyFormState();
	if (step(10, null, raise).hint !== 'ready') throw new Error('exerciseForm: raise ready');
	if (step(85, null, raise).hint !== 'good') throw new Error('exerciseForm: raise good');
	if (step(10, null, raise).flash !== 'rep') throw new Error('exerciseForm: raise rep counts');
	step(50, null, raise);
	const halfRaise = step(10, null, raise);
	if (halfRaise.flash !== 'missed' || halfRaise.reps !== 1) {
		throw new Error('exerciseForm: half raise rejected');
	}

	const bridge = FORM_MACHINES.bridge;
	state = emptyFormState();
	step(90, null, bridge);
	if (step(125, null, bridge).hint !== 'go') throw new Error('exerciseForm: bridge go');
	if (step(165, null, bridge).hint !== 'good') throw new Error('exerciseForm: bridge good');
	if (step(90, null, bridge).flash !== 'rep') throw new Error('exerciseForm: bridge rep counts');

	if (depthProgress(FORM_MACHINES.squat, 160) !== 0) throw new Error('exerciseForm: depth start');
	if (depthProgress(FORM_MACHINES.squat, 100) !== 1) throw new Error('exerciseForm: depth full');
	if (depthProgress(raise, 80) !== 1) throw new Error('exerciseForm: extend depth full');

	// Calibration shifts start/stand by the user's open angle, clamped, and keeps goodDeg.
	if (calibratedMachine('squat', null).standDeg !== 160) throw new Error('exerciseForm: calibrate null');
	const tightSquat = calibratedMachine('squat', 165);
	if (tightSquat.startDeg !== 140 || tightSquat.standDeg !== 150 || tightSquat.goodDeg !== 100) {
		throw new Error('exerciseForm: calibrate squat tight');
	}
	const extremeSquat = calibratedMachine('squat', 150);
	if (extremeSquat.startDeg !== 135 || extremeSquat.standDeg !== 145) {
		throw new Error('exerciseForm: calibrate clamp 15');
	}
	const lowRaise = calibratedMachine('frontRaise', 15);
	if (lowRaise.startDeg !== 35 || lowRaise.standDeg !== 25) {
		throw new Error('exerciseForm: calibrate extend');
	}

	// Crunch: hip angle folds from lying (~115°) to a curl (<=75°) and back.
	const crunch = FORM_MACHINES.crunch;
	state = emptyFormState();
	step(115, null, crunch);
	if (step(95, null, crunch).hint !== 'go') throw new Error('exerciseForm: crunch go');
	if (step(70, null, crunch).hint !== 'good') throw new Error('exerciseForm: crunch good');
	if (step(120, null, crunch).flash !== 'rep') throw new Error('exerciseForm: crunch rep');

	// Calf raise: ankle opens from flat (~90°) to toes (>=120°) and back.
	const calf = FORM_MACHINES.calf;
	state = emptyFormState();
	step(90, null, calf);
	if (step(125, null, calf).hint !== 'good') throw new Error('exerciseForm: calf good');
	if (step(90, null, calf).flash !== 'rep') throw new Error('exerciseForm: calf rep');

	if (!FORM_MACHINES.plank.hold) throw new Error('exerciseForm: plank is a hold');

	if (median([10, 20, 30]) !== 20) throw new Error('exerciseForm: median odd');
	if (median([10, 20, 30, 40]) !== 25) throw new Error('exerciseForm: median even');
	if (median([]) !== 0) throw new Error('exerciseForm: median empty');

	// Push-up body line: horizontal body, hip off the shoulder-ankle line.
	const shoulder = p(0, 0);
	const ankle = p(100, 0);
	if (Math.round(hipOffset(shoulder, p(50, 10), ankle) * 100) !== 10) {
		throw new Error('exerciseForm: sag offset');
	}
	if (Math.round(hipOffset(shoulder, p(50, -10), ankle) * 100) !== -10) {
		throw new Error('exerciseForm: pike offset');
	}
	if (hipOffset(shoulder, p(50, 0), ankle) !== 0) throw new Error('exerciseForm: straight body');

	const titleCases: [string, ExerciseId | null][] = [
		['Приседания со штангой', 'squat'],
		['Barbell Squat', 'squat'],
		['Отжимания от пола', 'pushup'],
		['Close-Grip Push-Up', 'pushup'],
		['Подъём штанги на бицепс', 'curl'],
		['Сгибание рук с гантелями', 'curl'],
		['Dumbbell Curl', 'curl'],
		['Жим штанги сидя в тренажёре Смита', 'press'],
		['Жим лёжа', 'press'],
		['Chest Dip', 'press'],
		['Разгибание рук на блоке', 'press'],
		['Жим ногами в тренажёре', 'squat'],
		['Выпады с гантелями', 'squat'],
		['Подъёмы гантелей перед собой', 'frontRaise'],
		['Махи гантелями в стороны', 'lateralRaise'],
		['Dumbbell Lateral Raise', 'lateralRaise'],
		['Разводка гантелей лёжа', 'lateralRaise'],
		['Становая тяга', 'hip'],
		['Румынская тяга', 'hip'],
		['Ягодичный мост', 'bridge'],
		['Тяга верхнего блока', 'curl'],
		['Подъёмы ног в висе', 'hip'],
		['Подъём коленей в висе', 'hip'],
		['Скручивания на 3/4', 'crunch'],
		['Велосипедные скручивания', 'crunch'],
		['Подъём на носки', 'calf'],
		['Планка', 'plank'],
		['Бег на беговой дорожке', null],
		['Растяжка икр лёжа с поддержкой', null]
	];
	for (const [title, want] of titleCases) {
		if (formExerciseForTitle(title) !== want) {
			throw new Error(`exerciseForm: title mapping «${title}»`);
		}
	}
}
