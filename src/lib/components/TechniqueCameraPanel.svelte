<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import AppButton from '$lib/components/AppButton.svelte';
	import {
		FORM_MACHINES,
		WARN_ASYMMETRY_DEG,
		WARN_ELBOW_DROP,
		WARN_ELBOW_LOCK_DEG,
		WARN_HEAD_FORWARD,
		WARN_HEEL_LIFT_DEG,
		WARN_KNEE_CAVE,
		WARN_LEAN_DEG,
		WARN_LINE_DEG,
		WARN_SHOULDERS_TILT,
		WARN_SWING_DEG,
		WARN_WRIST_BEND_DEG,
		calibratedMachine,
		depthProgress,
		elbowBelowRatio,
		emptyFormState,
		headForwardRatio,
		heelLiftDeg,
		hipOffset,
		jointAngleDeg,
		kneeCaveOffset,
		median,
		stepForm,
		torsoLeanDeg,
		wristBendDeg,
		type ExerciseId,
		type FormHint,
		type FormState,
		type FormWarn,
		type Point
	} from '$lib/domain/exerciseForm';
	import { translate } from '$lib/i18n/messages';
	import { resolvedLocale } from '$lib/stores/locale';

	// Bundled locally: no CDN / Google Storage dependency, works offline once the page is loaded.
	const ASSET_BASE = '/cam-check';
	const MODEL_URL = `${ASSET_BASE}/pose_landmarker_lite.task`;
	// Same tiny wasm module MediaPipe probes to pick the SIMD build.
	const SIMD_TEST = new Uint8Array([
		0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253,
		15, 253, 98, 11
	]);

	type Landmark = { x: number; y: number; visibility?: number };
	type PoseLandmarker = {
		detectForVideo(video: HTMLVideoElement, ts: number): { landmarks?: Landmark[][] };
	};
	type TasksVision = {
		FilesetResolver: { forVisionTasks(path: string): Promise<unknown> };
		PoseLandmarker: {
			createFromOptions(vision: unknown, options: unknown): Promise<PoseLandmarker>;
		};
	};
	type FrameMetrics =
		| { messageKey: string }
		| { angle: number; metric: number | null; warn: FormWarn | null; poseHintKey: string };

	const VISIBLE_MIN = 0.5;
	const VIEW_RATIO = 0.75;
	const SMOOTH_MS = 180;
	const JUMP_MAX_DEG = 40;
	const MIN_REP_MS = 450;
	const SHALLOW_TREND_DEG = 15;
	const PRESS_LEAN_DEG = 15;
	const PRESS_UPRIGHT_DEG = 30;
	const OPEN_EMA = 0.05;

	const EXERCISE_IDS: ExerciseId[] = [
		'squat',
		'pushup',
		'curl',
		'press',
		'frontRaise',
		'lateralRaise',
		'hip',
		'bridge',
		'crunch',
		'calf',
		'plank'
	];
	const EXERCISE_META: Record<ExerciseId, { labelKey: string; angleKey: string; metricKey: string | null }> = {
		squat: {
			labelKey: 'cameraCheck.exercise.squat',
			angleKey: 'cameraCheck.angle.knee',
			metricKey: 'cameraCheck.metric.lean'
		},
		pushup: {
			labelKey: 'cameraCheck.exercise.pushup',
			angleKey: 'cameraCheck.angle.elbow',
			metricKey: 'cameraCheck.metric.line'
		},
		curl: {
			labelKey: 'cameraCheck.exercise.curl',
			angleKey: 'cameraCheck.angle.elbow',
			metricKey: null
		},
		press: {
			labelKey: 'cameraCheck.exercise.press',
			angleKey: 'cameraCheck.angle.elbow',
			metricKey: null
		},
		frontRaise: {
			labelKey: 'cameraCheck.exercise.frontRaise',
			angleKey: 'cameraCheck.angle.shoulder',
			metricKey: null
		},
		lateralRaise: {
			labelKey: 'cameraCheck.exercise.lateralRaise',
			angleKey: 'cameraCheck.angle.shoulder',
			metricKey: null
		},
		hip: {
			labelKey: 'cameraCheck.exercise.hip',
			angleKey: 'cameraCheck.angle.hip',
			metricKey: null
		},
		bridge: {
			labelKey: 'cameraCheck.exercise.bridge',
			angleKey: 'cameraCheck.angle.hip',
			metricKey: null
		},
		crunch: {
			labelKey: 'cameraCheck.exercise.crunch',
			angleKey: 'cameraCheck.angle.hip',
			metricKey: null
		},
		calf: {
			labelKey: 'cameraCheck.exercise.calf',
			angleKey: 'cameraCheck.angle.ankle',
			metricKey: null
		},
		plank: {
			labelKey: 'cameraCheck.exercise.plank',
			angleKey: 'cameraCheck.metric.line',
			metricKey: null
		}
	};
	const HINTS: Record<ExerciseId, Partial<Record<FormHint, string>>> = {
		squat: {
			ready: 'cameraCheck.hint.squatReady',
			go: 'cameraCheck.hint.squatGo',
			good: 'cameraCheck.hint.squatGood',
			lean: 'cameraCheck.hint.squatLean',
			kneeCave: 'cameraCheck.hint.squatKneeCave',
			asym: 'cameraCheck.hint.squatAsym',
			headForward: 'cameraCheck.hint.headForward',
			heelLift: 'cameraCheck.hint.heelLift',
			unevenShoulders: 'cameraCheck.hint.unevenShoulders'
		},
		pushup: {
			ready: 'cameraCheck.hint.pushupReady',
			go: 'cameraCheck.hint.pushupGo',
			good: 'cameraCheck.hint.pushupGood',
			sag: 'cameraCheck.hint.pushupSag',
			pike: 'cameraCheck.hint.pushupPike',
			asym: 'cameraCheck.hint.pushupAsym',
			headForward: 'cameraCheck.hint.headForward'
		},
		curl: {
			ready: 'cameraCheck.hint.curlReady',
			go: 'cameraCheck.hint.curlGo',
			good: 'cameraCheck.hint.curlGood',
			swing: 'cameraCheck.hint.curlSwing',
			wristBend: 'cameraCheck.hint.wristBend',
			unevenShoulders: 'cameraCheck.hint.unevenShoulders'
		},
		press: {
			ready: 'cameraCheck.hint.pressReady',
			go: 'cameraCheck.hint.pressGo',
			good: 'cameraCheck.hint.pressGood',
			elbowLow: 'cameraCheck.hint.pressElbowLow',
			lean: 'cameraCheck.hint.pressLean',
			asym: 'cameraCheck.hint.pressAsym',
			grip: 'cameraCheck.hint.pressGrip',
			elbowLock: 'cameraCheck.hint.elbowLock',
			wristBend: 'cameraCheck.hint.wristBend',
			unevenShoulders: 'cameraCheck.hint.unevenShoulders'
		},
		frontRaise: {
			ready: 'cameraCheck.hint.shoulderReady',
			go: 'cameraCheck.hint.shoulderGo',
			good: 'cameraCheck.hint.shoulderGood'
		},
		lateralRaise: {
			ready: 'cameraCheck.hint.shoulderReady',
			go: 'cameraCheck.hint.shoulderGo',
			good: 'cameraCheck.hint.shoulderGood',
			unevenShoulders: 'cameraCheck.hint.unevenShoulders'
		},
		hip: {
			ready: 'cameraCheck.hint.hipReady',
			go: 'cameraCheck.hint.hipGo',
			good: 'cameraCheck.hint.hipGood'
		},
		bridge: {
			ready: 'cameraCheck.hint.bridgeReady',
			go: 'cameraCheck.hint.bridgeGo',
			good: 'cameraCheck.hint.bridgeGood'
		},
		crunch: {
			ready: 'cameraCheck.hint.crunchReady',
			go: 'cameraCheck.hint.crunchGo',
			good: 'cameraCheck.hint.crunchGood'
		},
		calf: {
			ready: 'cameraCheck.hint.calfReady',
			go: 'cameraCheck.hint.calfGo',
			good: 'cameraCheck.hint.calfGood'
		},
		plank: {
			ready: 'cameraCheck.hint.plankReady',
			good: 'cameraCheck.hint.plankGood',
			sag: 'cameraCheck.hint.pushupSag',
			pike: 'cameraCheck.hint.pushupPike'
		}
	};
	const MISSED: Record<ExerciseId, string> = {
		squat: 'cameraCheck.missed.squat',
		pushup: 'cameraCheck.missed.pushup',
		curl: 'cameraCheck.missed.curl',
		press: 'cameraCheck.missed.press',
		frontRaise: 'cameraCheck.missed.shoulder',
		lateralRaise: 'cameraCheck.missed.shoulder',
		hip: 'cameraCheck.missed.hip',
		bridge: 'cameraCheck.missed.bridge',
		crunch: 'cameraCheck.missed.crunch',
		calf: 'cameraCheck.missed.calf',
		plank: 'cameraCheck.missed.plank'
	};
	const VIEW_SETUP: Record<ExerciseId, string> = {
		squat: 'cameraCheck.setupSide',
		pushup: 'cameraCheck.setupSide',
		hip: 'cameraCheck.setupSide',
		bridge: 'cameraCheck.setupSide',
		frontRaise: 'cameraCheck.setupSide',
		curl: 'cameraCheck.setupFront',
		press: 'cameraCheck.setupFront',
		lateralRaise: 'cameraCheck.setupFront',
		crunch: 'cameraCheck.setupSide',
		calf: 'cameraCheck.setupSide',
		plank: 'cameraCheck.setupSide'
	};
	/** Joints to paint amber when a form warning is active. */
	const WARN_JOINTS: Partial<Record<FormHint, number[]>> = {
		lean: [11, 12, 23, 24],
		swing: [11, 12, 23, 24],
		sag: [23, 24],
		pike: [23, 24],
		elbowLow: [13, 14],
		asym: [13, 14],
		grip: [13, 14, 15, 16],
		kneeCave: [25, 26],
		headForward: [0, 11, 12],
		heelLift: [27, 28, 31, 32],
		unevenShoulders: [11, 12],
		wristBend: [15, 16],
		elbowLock: [13, 14]
	};
	const RISK_KEY = {
		low: 'cameraCheck.formOk',
		medium: 'cameraCheck.formSome',
		high: 'cameraCheck.formMany'
	} as const;

	// MediaPipe Pose landmark indices: shoulders 11/12, elbows 13/14, wrists 15/16,
	// hips 23/24, knees 25/26, ankles 27/28.
	const SKELETON = [
		[11, 23, 25, 27],
		[12, 24, 26, 28],
		[11, 13, 15],
		[12, 14, 16]
	];

	let {
		initialExercise = 'squat' as ExerciseId,
		showTabs = true
	}: { initialExercise?: ExerciseId; showTabs?: boolean } = $props();

	let lang = $derived($resolvedLocale);
	let videoEl = $state<HTMLVideoElement | null>(null);
	let canvasEl = $state<HTMLCanvasElement | null>(null);
	let status = $state<'idle' | 'loading' | 'running' | 'error'>('idle');
	let errorText = $state('');
	let exercise = $state<ExerciseId>(untrack(() => initialExercise));
	let reps = $state(0);
	let cleanReps = $state(0);
	let misses = $state(0);
	let angleDeg = $state(0);
	let metricDeg = $state<number | null>(null);
	let hint = $state<FormHint>('ready');
	let poseHintKey = $state('');
	let flashText = $state('');
	let flashMissed = $state(false);
	let openAngle = $state<number | null>(null);
	let loadProgress = $state<number | null>(null);
	let holdSeconds = $state(0);
	let facing = $state<'user' | 'environment'>('user');
	let switchingCamera = $state(false);
	let summaryOpen = $state(false);
	let warnTally = $state<Partial<Record<FormWarn, number>>>({});

	let disposed = false;
	let raf = 0;
	let stream: MediaStream | null = null;
	let detector: PoseLandmarker | null = null;
	let audioCtx: AudioContext | null = null;
	let countdownEnd = 0;
	let form: FormState = emptyFormState();
	let samples: { t: number; v: number }[] = [];
	let lastAngle: number | null = null;
	let lastFrameT = 0;
	let frameDt = 0;
	let baselineLean: number | null = null;
	let repStart = 0;
	let repHadWarn = false;
	let repWarns = new Set<FormWarn>();
	let bestDepth: number | null = null;
	let lastTime = -1;
	let flashUntil = 0;

	const WARN_SET = new Set<FormHint>([
		'lean',
		'sag',
		'pike',
		'elbowLow',
		'swing',
		'kneeCave',
		'asym',
		'grip',
		'headForward',
		'heelLift',
		'unevenShoulders',
		'wristBend',
		'elbowLock'
	]);
	const WARN_HINT = $derived(WARN_SET.has(hint));
	const risk = $derived.by(() => {
		const total = reps + misses;
		if (total === 0) return 'low' as const;
		const bad = reps - cleanReps + misses;
		if (bad * 2 > total) return 'high' as const;
		return bad > 0 ? ('medium' as const) : ('low' as const);
	});
	const summaryRemarks = $derived.by(() => {
		const rows = (Object.entries(warnTally) as [FormWarn, number][])
			.filter(([, n]) => n > 0)
			.sort((a, b) => b[1] - a[1])
			.slice(0, 3);
		return rows.map(([w, n]) => ({ key: HINTS[exercise][w] ?? '', n }));
	});
	const hintKey = $derived(HINTS[exercise][hint] ?? '');
	const machine = $derived(calibratedMachine(exercise, openAngle));
	const loadPct = $derived(Math.round((loadProgress ?? 0) * 100));
	const initializing = $derived(loadProgress !== null && loadProgress >= 0.9);
	const depthFrac = $derived(
		angleDeg <= 0 || status !== 'running' ? 0 : depthProgress(machine, angleDeg)
	);

	function stopCamera() {
		cancelAnimationFrame(raf);
		stream?.getTracks().forEach((track) => track.stop());
		stream = null;
		detector = null;
	}

	function reset() {
		form = emptyFormState();
		samples = [];
		lastAngle = null;
		lastFrameT = 0;
		frameDt = 0;
		baselineLean = null;
		openAngle = null;
		holdSeconds = 0;
		reps = 0;
		cleanReps = 0;
		misses = 0;
		repStart = 0;
		repHadWarn = false;
		repWarns.clear();
		warnTally = {};
		summaryOpen = false;
		bestDepth = null;
		angleDeg = 0;
		metricDeg = null;
		hint = 'ready';
		poseHintKey = '';
		flashText = '';
		flashMissed = false;
		flashUntil = 0;
	}

	function pickExercise(id: ExerciseId) {
		if (exercise === id) return;
		exercise = id;
		reset();
	}

	function drawFrame(
		ctx: CanvasRenderingContext2D,
		canvas: HTMLCanvasElement,
		video: HTMLVideoElement,
		lm: Landmark[] | undefined
	) {
		const w = canvas.width;
		const h = canvas.height;
		const now = performance.now();
		ctx.save();
		ctx.scale(-1, 1);
		ctx.drawImage(video, -w, 0, w, h);
		ctx.restore();

		const centerMessage = (text: string) => {
			ctx.fillStyle = '#fff';
			ctx.font = 'bold 24px sans-serif';
			ctx.textAlign = 'center';
			ctx.fillText(text, w / 2, h / 2);
			ctx.textAlign = 'left';
		};

		const countdownLeft = countdownEnd - now;
		if (countdownLeft > 0) {
			ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
			ctx.fillRect(0, 0, w, h);
			ctx.fillStyle = '#fff';
			ctx.font = 'bold 20px sans-serif';
			ctx.textAlign = 'center';
			ctx.fillText(translate(lang, 'cameraCheck.getReady'), w / 2, h / 2 - 70);
			ctx.font = 'bold 110px sans-serif';
			ctx.fillText(String(Math.ceil(countdownLeft / 1000)), w / 2, h / 2 + 32);
			ctx.textAlign = 'left';
			poseHintKey = '';
			return;
		}

		if (!lm) {
			poseHintKey = '';
			angleDeg = 0;
			metricDeg = null;
			hint = 'ready';
			centerMessage(translate(lang, 'cameraCheck.bodyInFrame'));
			return;
		}

		const px = (i: number): Point => ({ x: w - lm[i].x * w, y: lm[i].y * h });
		const vis = (i: number): boolean => (lm[i].visibility ?? 1) >= VISIBLE_MIN;
		const sideAngle = (a: number, b: number, c: number): number | null =>
			vis(a) && vis(b) && vis(c) ? jointAngleDeg(px(a), px(b), px(c)) : null;
		const avg = (values: number[]): number => values.reduce((s, v) => s + v, 0) / values.length;

		/** Shoulder width over torso length: high = facing the camera, low = sideways. */
		const viewRatio = (): number | null => {
			if (!vis(11) || !vis(12)) return null;
			const shoulderMid = { x: (px(11).x + px(12).x) / 2, y: (px(11).y + px(12).y) / 2 };
			const hipIdx = vis(23) ? 23 : vis(24) ? 24 : -1;
			let torso: number;
			if (hipIdx >= 0) {
				const hip = px(hipIdx);
				torso = Math.hypot(shoulderMid.x - hip.x, shoulderMid.y - hip.y);
			} else if (vis(0)) {
				// Upper-body-only framing: shoulder-to-nose ≈ 1/1.9 of shoulder-to-hip.
				torso = Math.hypot(shoulderMid.x - px(0).x, shoulderMid.y - px(0).y) * 1.9;
			} else {
				return null;
			}
			return torso > 0 ? Math.abs(px(11).x - px(12).x) / torso : null;
		};
		const isFrontView = (): boolean => {
			const ratio = viewRatio();
			return ratio !== null && ratio > VIEW_RATIO;
		};
		/** Squats, push-ups, hinges: side view is the accurate angle. */
		const sideViewHintKey = (): string => (isFrontView() ? 'cameraCheck.sideView' : '');
		/** Lateral raises: you must face the camera so the arm stays in the image plane. */
		const frontViewHintKey = (): string => {
			const ratio = viewRatio();
			return ratio !== null && ratio <= VIEW_RATIO ? 'cameraCheck.frontView' : '';
		};
		/** Hand point from index and pinky knuckles, thumb as fallback. */
		const handPoint = (side: 'L' | 'R'): Point | null => {
			// Both knuckles must be visible: a single noisy hand landmark gives false wrist warns.
			const [index, pinky] = side === 'L' ? [19, 17] : [20, 18];
			if (!vis(index) || !vis(pinky)) return null;
			return { x: (px(index).x + px(pinky).x) / 2, y: (px(index).y + px(pinky).y) / 2 };
		};
		const wristBent = (): boolean => {
			for (const [e, w, side] of [
				[13, 15, 'L'],
				[14, 16, 'R']
			] as const) {
				if (!vis(e) || !vis(w)) continue;
				const hand = handPoint(side);
				if (hand && wristBendDeg(px(e), px(w), hand) > WARN_WRIST_BEND_DEG) return true;
			}
			return false;
		};
		const heelRaised = (): boolean => {
			for (const [k, a, t] of [
				[25, 27, 31],
				[26, 28, 32]
			]) {
				if (vis(k) && vis(a) && vis(t) && heelLiftDeg(px(k), px(a), px(t)) > WARN_HEEL_LIFT_DEG) {
					return true;
				}
			}
			return false;
		};
		const shouldersUneven = (): boolean => {
			if (!vis(11) || !vis(12)) return false;
			const width = Math.abs(px(11).x - px(12).x);
			return width > 0 && Math.abs(px(11).y - px(12).y) > width * WARN_SHOULDERS_TILT;
		};
		const headForward = (): boolean => {
			if (!vis(0)) return false;
			for (const [s, hp] of [
				[11, 23],
				[12, 24]
			]) {
				if (vis(s) && vis(hp) && headForwardRatio(px(0), px(s), px(hp)) > WARN_HEAD_FORWARD) {
					return true;
				}
			}
			return false;
		};

		const compute = (): FrameMetrics => {
			if (exercise === 'squat') {
				const leftKnee = sideAngle(23, 25, 27);
				const rightKnee = sideAngle(24, 26, 28);
				const angles = [leftKnee, rightKnee].filter((v): v is number => v !== null);
				if (!angles.length) return { messageKey: 'cameraCheck.needLegs' };
				const leans: number[] = [];
				if (vis(11) && vis(23)) leans.push(torsoLeanDeg(px(11), px(23)));
				if (vis(12) && vis(24)) leans.push(torsoLeanDeg(px(12), px(24)));
				const metric = leans.length ? avg(leans) : null;
				const poseHintKey = sideViewHintKey();
				let warn: FormWarn | null = metric !== null && metric > WARN_LEAN_DEG ? 'lean' : null;
				// Front view only: knees drifting toward the midline against the ankles.
				if (
					!warn &&
					!poseHintKey &&
					vis(11) &&
					vis(12) &&
					vis(25) &&
					vis(26) &&
					vis(27) &&
					vis(28)
				) {
					const width = Math.abs(px(11).x - px(12).x);
					const centerX = (px(27).x + px(28).x) / 2;
					if (width > 0) {
						const inward = Math.max(
							kneeCaveOffset(px(25), px(27), centerX, width),
							kneeCaveOffset(px(26), px(28), centerX, width)
						);
						if (inward > WARN_KNEE_CAVE) warn = 'kneeCave';
					}
				}
				if (!warn && !poseHintKey && isFrontView() && shouldersUneven()) {
					warn = 'unevenShoulders';
				}
				if (!warn && !poseHintKey && heelRaised()) warn = 'heelLift';
				if (!warn && !poseHintKey && headForward()) warn = 'headForward';
				if (
					!warn &&
					leftKnee !== null &&
					rightKnee !== null &&
					Math.abs(leftKnee - rightKnee) > WARN_ASYMMETRY_DEG
				) {
					warn = 'asym';
				}
				// Min knee: bilateral squats read the same, lunges pick the working (front) leg.
				let angle = Math.min(...angles);
				// Depth alternative: hip at or below the knee line is a real parallel squat
				// even if a tall femur keeps the knee angle above 100°.
				if (!poseHintKey && vis(23) && vis(25) && px(23).y >= px(25).y) {
					angle = Math.min(angle, FORM_MACHINES.squat.goodDeg - 5);
				}
				return { angle, metric, warn, poseHintKey };
			}

			if (exercise === 'pushup') {
				const leftElbow = sideAngle(11, 13, 15);
				const rightElbow = sideAngle(12, 14, 16);
				const elbows = [leftElbow, rightElbow].filter((v): v is number => v !== null);
				if (!elbows.length) return { messageKey: 'cameraCheck.needArms' };
				const lines: number[] = [];
				const offsets: number[] = [];
				for (const [s, hp, a] of [
					[11, 23, 27],
					[12, 24, 28]
				]) {
					if (vis(s) && vis(hp) && vis(a)) {
						lines.push(jointAngleDeg(px(s), px(hp), px(a)));
						offsets.push(hipOffset(px(s), px(hp), px(a)));
					}
				}
				const metric = lines.length ? avg(lines) : null;
				let warn: FormWarn | null = null;
				if (metric !== null && metric < WARN_LINE_DEG) {
					warn = offsets.length && avg(offsets) < -0.02 ? 'pike' : 'sag';
				}
				if (!warn && headForward()) warn = 'headForward';
				if (
					!warn &&
					leftElbow !== null &&
					rightElbow !== null &&
					Math.abs(leftElbow - rightElbow) > WARN_ASYMMETRY_DEG
				) {
					warn = 'asym';
				}
				return { angle: avg(elbows), metric, warn, poseHintKey: sideViewHintKey() };
			}

			if (exercise === 'frontRaise' || exercise === 'lateralRaise') {
				// Shoulder angle against the torso: arms down ~5-15°, raised to shoulder height ~80-95°.
				const angles = [sideAngle(23, 11, 13), sideAngle(24, 12, 14)].filter(
					(v): v is number => v !== null
				);
				if (!angles.length) return { messageKey: 'cameraCheck.needArm' };
				const poseHintKey =
					exercise === 'frontRaise' ? sideViewHintKey() : frontViewHintKey();
				const warn: FormWarn | null =
					exercise === 'lateralRaise' && !poseHintKey && shouldersUneven()
						? 'unevenShoulders'
						: null;
				return { angle: avg(angles), metric: null, warn, poseHintKey };
			}

			if (exercise === 'hip' || exercise === 'bridge' || exercise === 'crunch') {
				// Hip hinge (deadlift, leg raises) and crunches both fold shoulder-hip-knee,
				// a bridge opens it from lying up to straight. Different thresholds, same angle.
				const angles = [sideAngle(11, 23, 25), sideAngle(12, 24, 26)].filter(
					(v): v is number => v !== null
				);
				if (!angles.length) return { messageKey: 'cameraCheck.needLegs' };
				return { angle: avg(angles), metric: null, warn: null, poseHintKey: sideViewHintKey() };
			}

			if (exercise === 'plank') {
				const lines: number[] = [];
				const offsets: number[] = [];
				for (const [s, hp, a] of [
					[11, 23, 27],
					[12, 24, 28]
				]) {
					if (vis(s) && vis(hp) && vis(a)) {
						lines.push(jointAngleDeg(px(s), px(hp), px(a)));
						offsets.push(hipOffset(px(s), px(hp), px(a)));
					}
				}
				if (!lines.length) return { messageKey: 'cameraCheck.needLegs' };
				const line = avg(lines);
				let warn: FormWarn | null = null;
				if (line < WARN_LINE_DEG) {
					warn = offsets.length && avg(offsets) < -0.02 ? 'pike' : 'sag';
				}
				return { angle: line, metric: null, warn, poseHintKey: sideViewHintKey() };
			}

			if (exercise === 'calf') {
				// Ankle angle knee-ankle-toe: flat foot ~90°, heels raised 120°+.
				const angles = [sideAngle(25, 27, 31), sideAngle(26, 28, 32)].filter(
					(v): v is number => v !== null
				);
				if (!angles.length) return { messageKey: 'cameraCheck.needFeet' };
				return { angle: avg(angles), metric: null, warn: null, poseHintKey: sideViewHintKey() };
			}

			const leftArm = sideAngle(11, 13, 15);
			const rightArm = sideAngle(12, 14, 16);
			const arms = [leftArm, rightArm].filter((v): v is number => v !== null);
			if (!arms.length) {
				return {
					messageKey: exercise === 'curl' ? 'cameraCheck.needArm' : 'cameraCheck.needArms'
				};
			}

			if (exercise === 'press') {
				// Overhead press only: sitting or standing upright, elbows must stay at shoulder level.
				// Lying bench press has elbows below the shoulders by design, no warning there.
				const drops: number[] = [];
				const leans: number[] = [];
				let upright = false;
				let uprightNoHip = false;
				let sawHip = false;
				const shoulderWidth =
					vis(11) && vis(12) ? Math.abs(px(11).x - px(12).x) : 0;
				for (const [s, e, hp] of [
					[11, 13, 23],
					[12, 14, 24]
				]) {
					if (!vis(s) || !vis(e)) continue;
					const shoulder = px(s);
					if (vis(hp)) {
						sawHip = true;
						const hip = px(hp);
						const torso = Math.hypot(hip.x - shoulder.x, hip.y - shoulder.y);
						if (torso <= 0) continue;
						const lean = torsoLeanDeg(shoulder, hip);
						// Incline bench (backrest 30-45°) is not an upright press: no elbow/lean warnings.
						if (lean < PRESS_UPRIGHT_DEG) {
							upright = true;
							leans.push(lean);
						}
						drops.push(elbowBelowRatio(shoulder, px(e), hip));
					} else if (shoulderWidth > 0) {
						// Upper-body framing (phone on a desk): hips are out of frame, scale by shoulder width.
						// Torso ≈ 1.25 × shoulder width, so the same 0.12 drop threshold applies.
						drops.push((px(e).y - shoulder.y) / (shoulderWidth * 1.25));
						uprightNoHip = true;
					}
				}
				if (!sawHip && uprightNoHip) upright = true;
				// Wrists must stack over the elbows: horizontal drift means a narrow (elbows out)
				// or wide grip, which loads the shoulder joint badly. Front view only.
				let gripBad = false;
				if (isFrontView() && shoulderWidth > 0) {
					for (const [e, w] of [
						[13, 15],
						[14, 16]
					]) {
						if (!vis(e) || !vis(w)) continue;
						if (Math.abs(px(w).x - px(e).x) > shoulderWidth * 0.4) gripBad = true;
					}
				}
				let warn: FormWarn | null = null;
				if (upright && drops.length > 0 && avg(drops) > WARN_ELBOW_DROP) {
					warn = 'elbowLow';
				} else if (upright && leans.length > 0 && avg(leans) > PRESS_LEAN_DEG) {
					warn = 'lean';
				} else if (gripBad) {
					warn = 'grip';
				} else if (avg(arms) > WARN_ELBOW_LOCK_DEG) {
					// Locking the elbows at the top shifts load from muscle to the joint.
					warn = 'elbowLock';
				} else if (isFrontView() && wristBent()) {
					warn = 'wristBend';
				} else if (isFrontView() && shouldersUneven()) {
					warn = 'unevenShoulders';
				} else if (
					isFrontView() &&
					leftArm !== null &&
					rightArm !== null &&
					Math.abs(leftArm - rightArm) > WARN_ASYMMETRY_DEG
				) {
					// Only frontal shots keep both arms the same length in projection.
					warn = 'asym';
				}
				const poseHintKey =
					leftArm === null || rightArm === null ? 'cameraCheck.needBothArms' : '';
				return { angle: avg(arms), metric: null, warn, poseHintKey };
			}

			// Curl: the working arm is whichever bends more, so a one-arm curl still counts.
			// Torso swing is measured against a slow baseline captured while the arms are extended.
			const leans: number[] = [];
			if (vis(11) && vis(23)) leans.push(torsoLeanDeg(px(11), px(23)));
			if (vis(12) && vis(24)) leans.push(torsoLeanDeg(px(12), px(24)));
			let warn: FormWarn | null = null;
			if (leans.length > 0) {
				const lean = avg(leans);
				const extended = Math.min(...arms) > FORM_MACHINES.curl.standDeg;
				if (form.phase === 'open' && extended) {
					baselineLean = baselineLean === null ? lean : baselineLean * 0.9 + lean * 0.1;
				} else if (baselineLean !== null && Math.abs(lean - baselineLean) > WARN_SWING_DEG) {
					warn = 'swing';
				}
			}
			if (!warn && wristBent()) warn = 'wristBend';
			if (!warn && isFrontView() && shouldersUneven()) warn = 'unevenShoulders';
			return { angle: Math.min(...arms), metric: null, warn, poseHintKey: '' };
		};

		const metrics = compute();
		if ('messageKey' in metrics) {
			poseHintKey = '';
			// Do not leave stale numbers and hints on screen while the body is out of frame.
			angleDeg = 0;
			metricDeg = null;
			hint = 'ready';
			centerMessage(translate(lang, metrics.messageKey));
			return;
		}

		// Time-based median window: stays ~180 ms even when a weak phone drops to 10 fps.
		if (lastFrameT > 0) {
			const dt = Math.min(500, now - lastFrameT);
			frameDt = frameDt === 0 ? dt : frameDt * 0.8 + dt * 0.2;
		}
		lastFrameT = now;
		const windowMs = Math.max(SMOOTH_MS, frameDt * 2.5);
		let angleValue: number;
		if (lastAngle !== null && Math.abs(metrics.angle - lastAngle) > JUMP_MAX_DEG) {
			// Single-frame landmark jump (occlusion, wrong person in the back): hold the last value.
			angleValue = lastAngle;
		} else {
			samples.push({ t: now, v: metrics.angle });
			while (samples.length > 0 && now - samples[0].t > windowMs) samples.shift();
			angleValue = median(samples.map((sample) => sample.v));
			lastAngle = angleValue;
		}

		let stepHint: FormHint;
		if (machine.hold) {
			// Hold exercises (plank): time accrues only while the body line is clean.
			const dt = frameDt > 0 ? Math.min(0.25, frameDt / 1000) : 0;
			if (!metrics.warn) holdSeconds += dt;
			stepHint = metrics.warn ?? 'good';
		} else {
			// Calibration: remember this person's fully open angle while they stand ready.
			const base = FORM_MACHINES[exercise];
			const readyZone =
				base.direction === 'extend' ? angleValue < base.standDeg + 15 : angleValue > base.standDeg - 15;
			if (form.phase === 'open' && readyZone) {
				openAngle = openAngle === null ? angleValue : openAngle * (1 - OPEN_EMA) + angleValue * OPEN_EMA;
			}

			const prevPhase = form.phase;
			const step = stepForm(form, machine, angleValue, metrics.warn);
			form = { phase: step.phase, extreme: step.extreme, reps: step.reps };
			if (prevPhase === 'open' && step.phase === 'close') {
				repStart = now;
				repHadWarn = false;
				repWarns.clear();
			}
			if (step.phase === 'close' && metrics.warn) repHadWarn = true;
			// Locked elbows only happen at the top (open phase), where stepForm hides warnings.
			if (metrics.warn) {
				repHadWarn = true;
				repWarns.add(metrics.warn);
			}

			if (step.flash === 'rep') {
				if (now - repStart < MIN_REP_MS) {
					// Bounce: too fast for a controlled rep, drop it from the count.
					form = { phase: 'open', extreme: 180, reps: Math.max(0, step.reps - 1) };
					reps = form.reps;
					flashMissed = true;
					misses += 1;
					flashText = translate(lang, 'cameraCheck.tooFast');
					flashUntil = now + 1200;
				} else {
					const extend = machine.direction === 'extend';
					const shallow =
						bestDepth !== null &&
						(extend
							? step.extreme < bestDepth - SHALLOW_TREND_DEG
							: step.extreme > bestDepth + SHALLOW_TREND_DEG);
					if (bestDepth === null || (extend ? step.extreme > bestDepth : step.extreme < bestDepth)) {
						bestDepth = step.extreme;
					}
					if (!repHadWarn && !shallow) cleanReps += 1;
					for (const w of repWarns) {
						warnTally[w] = (warnTally[w] ?? 0) + 1;
					}
					navigator.vibrate?.(30);
					beep();
					flashMissed = repHadWarn || shallow;
					flashText = repHadWarn
						? translate(lang, 'cameraCheck.repWithRemark', { n: String(step.reps) })
						: shallow
							? translate(lang, 'cameraCheck.repShallow', { n: String(step.reps) })
							: translate(lang, 'cameraCheck.repFlash', { n: String(step.reps) });
					flashUntil = now + 1200;
					reps = step.reps;
				}
			} else if (step.flash === 'missed') {
				flashMissed = true;
				misses += 1;
				flashText = translate(lang, MISSED[exercise]);
				flashUntil = now + 1200;
				reps = step.reps;
			} else {
				reps = step.reps;
			}
			stepHint = step.hint;
			if (metrics.warn === 'elbowLock' && form.phase === 'open' && step.flash !== 'rep') {
				stepHint = 'elbowLock';
			}
		}
		angleDeg = angleValue;
		metricDeg = metrics.metric;
		hint = stepHint;
		poseHintKey = metrics.poseHintKey;

		const warnJoints = new Set(
			stepHint === 'asym' && exercise === 'squat' ? [25, 26] : (WARN_JOINTS[stepHint] ?? [])
		);
		ctx.strokeStyle = '#00e676';
		ctx.lineWidth = 3;
		for (const chain of SKELETON) {
			const pts = chain.map(px);
			ctx.beginPath();
			ctx.moveTo(pts[0].x, pts[0].y);
			for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
			ctx.stroke();
			for (let i = 0; i < pts.length; i++) {
				const flagged = warnJoints.has(chain[i]);
				ctx.beginPath();
				ctx.arc(pts[i].x, pts[i].y, flagged ? 7 : 5, 0, Math.PI * 2);
				ctx.fillStyle = flagged ? '#ffd54f' : '#00e676';
				ctx.fill();
			}
		}

		if (now < flashUntil) {
			ctx.fillStyle = flashMissed ? '#ffd54f' : '#00e676';
			ctx.font = 'bold 44px sans-serif';
			ctx.textAlign = 'center';
			ctx.fillText(flashText, w / 2, h / 2);
			ctx.textAlign = 'left';
		}
	}

	function beep() {
		if (!audioCtx) return;
		const osc = audioCtx.createOscillator();
		const gain = audioCtx.createGain();
		osc.frequency.value = 880;
		gain.gain.value = 0.08;
		osc.connect(gain).connect(audioCtx.destination);
		osc.start();
		gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.12);
		osc.stop(audioCtx.currentTime + 0.13);
	}

	/** Streams a local asset and reports download progress for the loading bar. */
	async function fetchBytes(url: string, onProgress: (fraction: number) => void): Promise<Uint8Array> {
		const res = await fetch(url);
		if (!res.ok) throw new Error(`Asset ${res.status}`);
		const total = Number(res.headers.get('content-length')) || 0;
		if (!res.body || total === 0) {
			const bytes = new Uint8Array(await res.arrayBuffer());
			onProgress(1);
			return bytes;
		}
		const reader = res.body.getReader();
		const chunks: Uint8Array[] = [];
		let received = 0;
		for (;;) {
			const { done, value } = await reader.read();
			if (done) break;
			chunks.push(value);
			received += value.length;
			onProgress(Math.min(1, received / total));
		}
		const bytes = new Uint8Array(received);
		let offset = 0;
		for (const chunk of chunks) {
			bytes.set(chunk, offset);
			offset += chunk.length;
		}
		return bytes;
	}

	async function detectSimd(): Promise<boolean> {
		try {
			await WebAssembly.instantiate(SIMD_TEST);
			return true;
		} catch {
			return false;
		}
	}

	function loop() {
		if (disposed) return;
		const video = videoEl;
		const canvas = canvasEl;
		if (!video || !canvas || !detector) return;
		if (video.readyState >= 2 && video.currentTime !== lastTime) {
			lastTime = video.currentTime;
			const result = detector.detectForVideo(video, performance.now());
			const ctx = canvas.getContext('2d');
			if (ctx) drawFrame(ctx, canvas, video, result.landmarks?.[0]);
		}
		raf = requestAnimationFrame(loop);
	}

	async function start() {
		if (status === 'loading' || status === 'running') return;
		status = 'loading';
		errorText = '';
		try {
			if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia)
				throw new Error(translate(lang, 'cameraCheck.secureError'));
			stream = await navigator.mediaDevices.getUserMedia({
				video: { facingMode: { ideal: facing }, width: 640, height: 480 }
			});
			if (disposed) {
				stopCamera();
				return;
			}
			const video = videoEl;
			const canvas = canvasEl;
			if (!video || !canvas) throw new Error(translate(lang, 'cameraCheck.notReady'));
			video.srcObject = stream;
			await video.play();
			canvas.width = video.videoWidth;
			canvas.height = video.videoHeight;

			try {
				audioCtx ??= new AudioContext();
				void audioCtx.resume();
			} catch {
				/* sound is optional */
			}
			/* Lazy chunk: MediaPipe JS loads only when the camera starts, not on app boot. */
			loadProgress = 0;
			const tasks = (await import('@mediapipe/tasks-vision')) as unknown as TasksVision;
			loadProgress = 0.02;

			// Stream every asset ourselves so the bar moves through the whole ~15 MB download
			// instead of sitting at 0% while the wasm loads silently inside MediaPipe.
			const prefix = (await detectSimd())
				? 'vision_wasm_internal'
				: 'vision_wasm_nosimd_internal';
			const loaderBytes = await fetchBytes(`${ASSET_BASE}/${prefix}.js`, (p) => {
				loadProgress = 0.02 + p * 0.02;
			});
			const wasmBytes = await fetchBytes(`${ASSET_BASE}/${prefix}.wasm`, (p) => {
				loadProgress = 0.04 + p * 0.58;
			});
			const modelBytes = await fetchBytes(MODEL_URL, (p) => {
				loadProgress = 0.62 + p * 0.28;
			});
			// The last 10% is wasm compile + graph init, which takes ~10 s on a phone.
			loadProgress = 0.9;
			const loaderUrl = URL.createObjectURL(
				new Blob([loaderBytes as BlobPart], { type: 'text/javascript' })
			);
			const wasmUrl = URL.createObjectURL(
				new Blob([wasmBytes as BlobPart], { type: 'application/wasm' })
			);
			const fileset = { wasmLoaderPath: loaderUrl, wasmBinaryPath: wasmUrl };
			const options = (delegate: string) => ({
				baseOptions: { modelAssetBuffer: modelBytes, delegate },
				runningMode: 'VIDEO',
				numPoses: 1
			});
			try {
				try {
					detector = await tasks.PoseLandmarker.createFromOptions(fileset, options('GPU'));
				} catch {
					detector = await tasks.PoseLandmarker.createFromOptions(fileset, options('CPU'));
				}
			} catch {
				// Blob fileset failed on an exotic browser: fall back to plain same-origin URLs.
				const vision = await tasks.FilesetResolver.forVisionTasks(ASSET_BASE);
				detector = await tasks.PoseLandmarker.createFromOptions(vision, options('CPU'));
			}
			URL.revokeObjectURL(loaderUrl);
			URL.revokeObjectURL(wasmUrl);
			if (disposed) {
				stopCamera();
				return;
			}
			loadProgress = 1;
			loadProgress = null;
			reset();
			countdownEnd = performance.now() + 3000;
			status = 'running';
			raf = requestAnimationFrame(loop);
		} catch (err) {
			loadProgress = null;
			stopCamera();
			status = 'error';
			errorText = err instanceof Error ? err.message : String(err);
		}
	}

	async function switchCamera() {
		if (status !== 'running' || switchingCamera) return;
		switchingCamera = true;
		const next: 'user' | 'environment' = facing === 'user' ? 'environment' : 'user';
		try {
			const nextStream = await navigator.mediaDevices.getUserMedia({
				video: { facingMode: { ideal: next }, width: 640, height: 480 }
			});
			const video = videoEl;
			const canvas = canvasEl;
			if (!video || !canvas) {
				nextStream.getTracks().forEach((track) => track.stop());
				return;
			}
			cancelAnimationFrame(raf);
			stream?.getTracks().forEach((track) => track.stop());
			stream = nextStream;
			facing = next;
			video.srcObject = nextStream;
			await video.play();
			canvas.width = video.videoWidth;
			canvas.height = video.videoHeight;
			// Keep rep totals, restart smoothing and calibration for the new view.
			samples = [];
			lastAngle = null;
			lastFrameT = 0;
			frameDt = 0;
			baselineLean = null;
			openAngle = null;
			lastTime = -1;
			raf = requestAnimationFrame(loop);
		} catch {
			/* keep the current camera if the requested one is unavailable */
		} finally {
			switchingCamera = false;
		}
	}

	onMount(() => {
		return () => {
			disposed = true;
			stopCamera();
			void audioCtx?.close();
		};
	});
</script>

<div class="cam-check">
	{#if showTabs}
		<div class="cam-check__pick">
			{#each EXERCISE_IDS as id (id)}
				<button
					type="button"
					class="cam-check__tab"
					class:cam-check__tab--on={exercise === id}
					aria-pressed={exercise === id}
					onclick={() => pickExercise(id)}
				>
					{translate(lang, EXERCISE_META[id].labelKey)}
				</button>
			{/each}
		</div>
	{/if}

	<div class="cam-check__stage">
		<video bind:this={videoEl} playsinline muted class="cam-check__video"></video>
		<canvas
			bind:this={canvasEl}
			class="cam-check__canvas"
			aria-label={translate(lang, 'cameraCheck.overlayAria')}
		></canvas>
		{#if status === 'running'}
			<div class="cam-check__actions">
				<button
					type="button"
					class="cam-check__icon-btn"
					class:cam-check__icon-btn--on={summaryOpen}
					aria-pressed={summaryOpen}
					aria-label={translate(lang, 'cameraCheck.summaryTitle')}
					title={translate(lang, 'cameraCheck.summaryTitle')}
					onclick={() => (summaryOpen = !summaryOpen)}
				>
					<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
						<path
							d="M8 6h11M8 12h11M8 18h11M4 6h.01M4 12h.01M4 18h.01"
							fill="none"
							stroke="currentColor"
							stroke-width="2"
							stroke-linecap="round"
							stroke-linejoin="round"
						/>
					</svg>
				</button>
				<button
					type="button"
					class="cam-check__icon-btn"
					aria-label={translate(lang, 'cameraCheck.reset')}
					title={translate(lang, 'cameraCheck.reset')}
					onclick={reset}
				>
					<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
						<path
							d="M3 12a9 9 0 1 0 2.6-6.4L3 8M3 3v5h5"
							fill="none"
							stroke="currentColor"
							stroke-width="2"
							stroke-linecap="round"
							stroke-linejoin="round"
						/>
					</svg>
				</button>
				<button
					type="button"
					class="cam-check__icon-btn"
					disabled={switchingCamera}
					aria-label={translate(lang, 'cameraCheck.switchCamera')}
					title={translate(lang, 'cameraCheck.switchCamera')}
					onclick={switchCamera}
				>
					<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
						<path
							d="M4 12a8 8 0 0 1 13.7-5.7L20 8V3M20 12a8 8 0 0 1-13.7 5.7L4 16v5"
							fill="none"
							stroke="currentColor"
							stroke-width="2"
							stroke-linecap="round"
							stroke-linejoin="round"
						/>
					</svg>
				</button>
			</div>
		{/if}
		{#if status !== 'running'}
			<div class="cam-check__overlay">
				{#if status === 'loading'}
					<p>
						{translate(
							lang,
							initializing ? 'cameraCheck.initializing' : 'cameraCheck.loading'
						)}{#if loadProgress !== null}
							{' '}{loadPct}%{/if}
					</p>
					<div class="cam-check__loadbar" aria-hidden="true">
						<span
							class:cam-check__loadbar-busy={initializing}
							style:width={`${loadPct}%`}
						></span>
					</div>
				{:else}
					<svg class="cam-check__figure" viewBox="0 0 140 90" aria-hidden="true">
						<line
							x1="8"
							y1="78"
							x2="132"
							y2="78"
							stroke="currentColor"
							stroke-opacity="0.25"
							stroke-width="2"
						/>
						<circle cx="66" cy="14" r="8" fill="currentColor" />
						{#if VIEW_SETUP[exercise] === 'cameraCheck.setupFront'}
							<rect x="44" y="25" width="44" height="14" rx="7" fill="currentColor" />
							<rect x="58" y="40" width="16" height="36" rx="6" fill="currentColor" />
						{:else}
							<rect x="56" y="25" width="20" height="16" rx="7" fill="currentColor" />
							<rect x="59" y="42" width="14" height="34" rx="6" fill="currentColor" />
						{/if}
						<rect
							x="106"
							y="32"
							width="20"
							height="14"
							rx="3"
							fill="none"
							stroke="currentColor"
							stroke-width="2"
						/>
						<circle cx="116" cy="39" r="4" fill="none" stroke="currentColor" stroke-width="2" />
					</svg>
					<p class="cam-check__setup-text">{translate(lang, VIEW_SETUP[exercise])}</p>
					{#if status === 'error'}
						<p class="cam-check__error">{errorText}</p>
					{/if}
					<AppButton onclick={start}>
						{status === 'error'
							? translate(lang, 'cameraCheck.retry')
							: translate(lang, 'cameraCheck.start')}
					</AppButton>
				{/if}
			</div>
		{/if}
	</div>

	<div class="cam-check__below">
	{#if status === 'running' && summaryOpen}
		<div class="cam-check__summary" role="status">
			<p class="cam-check__summary-title">{translate(lang, 'cameraCheck.summaryTitle')}</p>
			{#if summaryRemarks.length > 0}
				<p class="cam-check__summary-lead">{translate(lang, 'cameraCheck.summaryRemarks')}</p>
				<ul class="cam-check__summary-list">
					{#each summaryRemarks as row (row.key)}
						<li>{translate(lang, row.key)}</li>
					{/each}
				</ul>
			{:else}
				<p class="cam-check__summary-lead">{translate(lang, 'cameraCheck.summaryNoRemarks')}</p>
			{/if}
			<AppButton variant="secondary" block onclick={() => (summaryOpen = false)}>
				{translate(lang, 'cameraCheck.summaryBack')}
			</AppButton>
		</div>
	{:else if status === 'running'}
		<div class="cam-check__live">
			<div class="cam-check__tile">
				<span
					>{translate(
						lang,
						exercise === 'plank' ? 'cameraCheck.hold' : 'cameraCheck.reps'
					)}</span
				>
				<strong
					>{exercise === 'plank'
						? `${Math.floor(holdSeconds)} ${translate(lang, 'cameraCheck.secShort')}`
						: reps}</strong
				>
				{#if exercise !== 'plank'}
					<em class="cam-check__clean"
						>{translate(lang, 'cameraCheck.cleanShort', { n: String(cleanReps) })}</em
					>
					<em
						class="cam-check__clean"
						class:cam-check__risk--medium={risk === 'medium'}
						class:cam-check__risk--high={risk === 'high'}
						>{translate(lang, RISK_KEY[risk])}</em
					>
				{/if}
			</div>
			<div class="cam-check__tile">
				<span>{translate(lang, EXERCISE_META[exercise].angleKey)}</span>
				<strong>{Math.round(angleDeg)}°</strong>
			</div>
			{#if EXERCISE_META[exercise].metricKey && metricDeg !== null}
				<div class="cam-check__tile">
					<span>{translate(lang, EXERCISE_META[exercise].metricKey ?? '')}</span>
					<strong>{Math.round(metricDeg)}°</strong>
				</div>
			{/if}
			<div class="cam-check__tile" class:cam-check__tile--miss={misses > 0}>
				<span>{translate(lang, 'cameraCheck.misses')}</span>
				<strong>{misses}</strong>
			</div>
		</div>

		{#if !machine.hold}
			<div class="cam-check__depth">
				<div class="cam-check__depth-head">
					<span>{translate(lang, 'cameraCheck.depth')}</span>
					<span>{Math.round(depthFrac * 100)}%</span>
				</div>
				<div class="cam-check__depth-track" aria-hidden="true">
					<span
						class="cam-check__depth-fill"
						class:cam-check__depth-fill--full={depthFrac >= 1}
						style:width={`${Math.round(depthFrac * 100)}%`}
					></span>
				</div>
			</div>
		{/if}

		<div class="cam-check__feedback" role="status" aria-live="polite">
			{#if hintKey}
				<p
					class="cam-check__hint"
					class:cam-check__hint--warn={WARN_HINT}
					class:cam-check__hint--good={hint === 'good'}
				>
					{translate(lang, hintKey)}
				</p>
			{/if}
			{#if poseHintKey}
				<p class="cam-check__pose-hint">{translate(lang, poseHintKey)}</p>
			{/if}
		</div>
	{/if}
	</div>
</div>

<style>
	.cam-check__pick {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		margin-bottom: 12px;
	}

	.cam-check__tab {
		padding: 8px 14px;
		border: 1px solid var(--border);
		border-radius: 999px;
		background: transparent;
		color: var(--foreground);
		font-size: 0.875rem;
	}

	.cam-check__tab--on {
		border-color: var(--foreground);
		background: var(--foreground);
		color: var(--background);
	}

	.cam-check__stage {
		position: relative;
		width: 100%;
		aspect-ratio: 4 / 3;
		max-height: 56vh;
		overflow: hidden;
		border-radius: 16px;
		background: #000;
	}

	.cam-check__video {
		display: none;
	}

	.cam-check__canvas {
		display: block;
		width: 100%;
		height: 100%;
		object-fit: contain;
	}

	.cam-check__actions {
		position: absolute;
		top: 10px;
		right: 10px;
		display: flex;
		gap: 8px;
	}

	.cam-check__icon-btn {
		display: grid;
		place-items: center;
		width: 36px;
		height: 36px;
		padding: 0;
		border: 0;
		border-radius: 999px;
		background: rgb(0 0 0 / 0.55);
		color: #fff;
		cursor: pointer;
	}

	.cam-check__icon-btn:disabled {
		opacity: 0.5;
	}

	.cam-check__icon-btn--on {
		background: var(--color-accent, #7c3aed);
		color: #fff;
	}

	.cam-check__summary {
		display: flex;
		flex-direction: column;
		gap: 0.35rem;
		margin: 12px 0;
		padding: 0.75rem 0.85rem;
		border: 1px solid var(--border);
		border-radius: var(--radius-control, 0.75rem);
		font-size: 0.875rem;
		line-height: 1.35;
		color: var(--foreground);
	}

	.cam-check__summary p {
		margin: 0;
	}

	.cam-check__summary-title {
		font-weight: 650;
	}

	.cam-check__summary-lead {
		margin-top: 0.15rem;
		font-size: 0.8125rem;
		color: var(--muted-foreground);
	}

	.cam-check__summary-list {
		margin: 0;
		padding-left: 1.1rem;
		font-size: 0.8125rem;
	}

	.cam-check__summary :global(.btn-secondary),
	.cam-check__summary :global(button) {
		margin-top: 0.4rem;
	}

	.cam-check__overlay {
		position: absolute;
		inset: 0;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 12px;
		padding: 16px;
		text-align: center;
		color: #fff;
	}

	.cam-check__error {
		margin: 0;
		color: #ff8a80;
		font-size: 0.875rem;
	}

	.cam-check__figure {
		width: 140px;
		height: 90px;
		color: #fff;
		opacity: 0.85;
	}

	.cam-check__setup-text {
		margin: 0;
		max-width: 260px;
		font-size: 0.875rem;
		line-height: 1.4;
		color: #fff;
	}

	.cam-check__loadbar {
		width: min(220px, 70%);
		height: 6px;
		overflow: hidden;
		border-radius: 999px;
		background: rgb(255 255 255 / 0.2);
	}

	.cam-check__loadbar span {
		display: block;
		height: 100%;
		border-radius: inherit;
		background: #fff;
		transition: width 120ms linear;
	}

	.cam-check__loadbar-busy {
		animation: cam-check-pulse 0.9s ease-in-out infinite alternate;
	}

	@keyframes cam-check-pulse {
		from {
			opacity: 0.55;
		}
		to {
			opacity: 1;
		}
	}

	/* Reserved height for tiles/depth/hint: the sheet keeps one size from loading to running. */
	.cam-check__below {
		min-height: 13rem;
	}

	.cam-check__live {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(84px, 1fr));
		gap: 8px;
		margin: 12px 0;
	}

	.cam-check__tile {
		display: flex;
		flex-direction: column;
		gap: 2px;
		padding: 8px 10px;
		border: 1px solid var(--border);
		border-radius: 12px;
		font-size: 0.75rem;
		color: var(--muted-foreground);
	}

	.cam-check__tile strong {
		font-size: 1.375rem;
		line-height: 1.1;
		font-variant-numeric: tabular-nums;
		color: var(--foreground);
		transition: color 150ms ease;
	}

	.cam-check__clean {
		font-style: normal;
		font-size: 0.6875rem;
		line-height: 1.2;
		color: var(--muted-foreground);
		font-variant-numeric: tabular-nums;
	}

	.cam-check__risk--medium,
	.cam-check__risk--high {
		color: #b45309;
	}

	.cam-check__tile--miss strong {
		color: #ffb300;
	}

	.cam-check__depth {
		margin-bottom: 10px;
	}

	.cam-check__depth-head {
		display: flex;
		justify-content: space-between;
		margin-bottom: 4px;
		font-size: 0.75rem;
		color: var(--muted-foreground);
		font-variant-numeric: tabular-nums;
	}

	.cam-check__depth-track {
		height: 8px;
		overflow: hidden;
		border-radius: 999px;
		background: var(--border);
	}

	.cam-check__depth-fill {
		display: block;
		height: 100%;
		border-radius: inherit;
		background: var(--foreground);
		transition: width 80ms linear;
	}

	.cam-check__depth-fill--full {
		background: #00e676;
	}

	/* Reserved height: the hint and pose line swap without shifting tiles or the button. */
	.cam-check__feedback {
		min-height: 4.5rem;
	}

	.cam-check__hint {
		margin: 0 0 6px;
		font-size: 1rem;
		font-weight: 600;
		line-height: 1.35;
		color: var(--foreground);
		transition: color 150ms ease;
	}

	.cam-check__hint--good {
		color: #00e676;
	}

	.cam-check__hint--warn {
		color: #ffb300;
	}

	.cam-check__pose-hint {
		margin: 0;
		font-size: 0.8125rem;
		line-height: 1.35;
		color: #ffb300;
	}

	/* Narrow phones (iPhone SE class): tighter tiles and smaller type so nothing wraps. */
	@media (max-width: 400px) {
		.cam-check__live {
			grid-template-columns: repeat(auto-fit, minmax(72px, 1fr));
			gap: 6px;
			margin: 10px 0;
		}

		.cam-check__tile {
			padding: 6px 8px;
			border-radius: 10px;
			font-size: 0.6875rem;
		}

		.cam-check__tile strong {
			font-size: 1.25rem;
		}

		.cam-check__depth-head {
			font-size: 0.6875rem;
		}

		.cam-check__feedback {
			min-height: 4.1rem;
		}

		.cam-check__below {
			min-height: 12rem;
		}

		.cam-check__hint {
			font-size: 0.9375rem;
		}

		.cam-check__pose-hint {
			font-size: 0.75rem;
		}
	}
</style>
