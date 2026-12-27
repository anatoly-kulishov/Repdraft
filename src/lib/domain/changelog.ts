/**
 * In-app “What’s new” for Profile version tap.
 * Update on each release: newest first. Keep 4-6 entries; short athlete-facing bullets.
 * Plain language only: no sticky / toast / PWA / lightbox jargon.
 */
import type { AppLocale } from '../i18n/locale';

export type ChangelogRelease = {
	/** Semver without `v`, must match package.json / GitHub tag. */
	version: string;
	highlights: Record<AppLocale, string[]>;
};

/** Newest first. */
export const CHANGELOG: readonly ChangelogRelease[] = [
	{
		version: '0.33.3',
		highlights: {
			ru: [
				'Проверка техники: итог подхода с советами, иконки сброса и камеры, крестик закрытия',
				'Больше подсказок: полное выпрямление локтей, кисть, голова вперёд, пятки, перекос плеч',
				'Демо проверки техники доступно из Профиля'
			],
			en: [
				'Technique check: set summary with tips, reset and camera icons, close button',
				'More hints: locked elbows, wrist, head forward, heels, uneven shoulders',
				'Technique check demo is available from Profile'
			]
		}
	},
	{
		version: '0.33.2',
		highlights: {
			ru: [
				'Загрузка проверки техники показывает честный прогресс: библиотека, WASM, модель',
				'Полоса больше не стоит на 0% и не прыгает сразу в 100%',
				'В проверке техники можно сменить камеру: фронтальная или задняя'
			],
			en: [
				'Technique check loading shows real progress: library, WASM, model',
				'The bar no longer sits at 0% and jumps straight to 100%',
				'Technique check can switch between the front and back camera'
			]
		}
	},
	{
		version: '0.33.1',
		highlights: {
			ru: [
				'Проверка техники на iPhone: видео больше не растягивается и не обрезается',
				'Кадр камеры показывается в своих пропорциях, шторка не уезжает за экран'
			],
			en: [
				'Technique check on iPhone: the video is no longer stretched or cropped',
				'The camera frame keeps its real aspect ratio and the sheet stays on screen'
			]
		}
	},
	{
		version: '0.33.0',
		highlights: {
			ru: [
				'В live: «Проверка техники» открывает камеру и считает повторы текущего упражнения',
				'Подсказки по ошибкам: локти ниже плеч, кисти не над локтями, наклон, провисание таза, колени внутрь',
				'Видео не записывается и не отправляется: разбор идёт на устройстве'
			],
			en: [
				'Live: “Technique check” opens the camera and counts reps of the current exercise',
				'Form warnings: elbows below shoulders, wrists off elbows, lean, sagging hips, knees caving in',
				'Video is not recorded or uploaded: analysis runs on the device'
			]
		}
	},
	{
		version: '0.32.35',
		highlights: {
			ru: [
				'В истории упражнения «ещё N» раскрывает остальные подходы',
				'Повторный тап сворачивает список обратно',
				'На live нижняя панель снова с непрозрачным фоном: подходы не просвечивают'
			],
			en: [
				'In exercise history, “+N more” opens the rest of the sets',
				'Tap again to collapse the list',
				'Live bottom bar is opaque again: sets no longer show through'
			]
		}
	},
	{
		version: '0.32.34',
		highlights: {
			ru: [
				'«Собрать на сегодня» смотрит на зоны следующего плана и свежие мышцы за ~30 дней',
				'С главной убрана лишняя ссылка: вход через тренировки, редактор и /ai',
				'Экран «на сегодня» без дубля кнопки поверх автосборки'
			],
			en: [
				'“Build for today” uses next-plan zones and ~30-day freshness',
				'Home no longer shows a second today link; use Workouts, builder, or /ai',
				'Today mode skips the duplicate CTA while auto-building'
			]
		}
	},
	{
		version: '0.32.33',
		highlights: {
			ru: [
				'«Собрать на сегодня»: зоны по восстановлению и короткий список под зал или дом',
				'ИИ выбирает упражнения только из этого списка, сохранение после просмотра',
				'Анкета больше не всплывает сама: только из настроек тренировки'
			],
			en: [
				'“Build for today”: recovered zones and a shortlist for gym or home',
				'AI picks only from that list; you save after preview',
				'Intake no longer pops up on its own: only from training settings'
			]
		}
	},
	{
		version: '0.32.32',
		highlights: {
			ru: [
				'На главной снова круглая кнопка черновика справа, а не широкая «К редактору» поверх таббара',
				'«Назад» после захода из поиска ведёт внутрь приложения, а не обратно в Google',
				'Иконка сайта снова отдаётся с apex без редиректа: Яндекс сможет взять favicon'
			],
			en: [
				'Home shows the round draft button on the right again, not a wide “To editor” over the tab bar',
				'Back after landing from search stays in the app instead of returning to Google',
				'Site icon is served on the apex without a redirect so Yandex can pick up the favicon'
			]
		}
	},
	{
		version: '0.32.31',
		highlights: {
			ru: ['«Рекорды» открываются без мигания: сразу видно список или «Рекордов пока нет»'],
			en: ['Records opens without flicker: you see the list or “no records yet” right away']
		}
	},
	{
		version: '0.32.30',
		highlights: {
			ru: ['Шапка экрана стала плотнее: при прокрутке текст больше не проступает сквозь неё'],
			en: ['The screen header is denser: text no longer shows through it while you scroll']
		}
	},
	{
		version: '0.32.29',
		highlights: {
			ru: [
				'Политика и соглашение читаются легче: нумерованные пункты, списки, спокойные отступы',
				'В обратной связи почта аккаунта больше не правится вручную',
				'Тексты в очереди тренера без «тренировался/тренировалась»',
				'На экране реквизитов только заполненные данные, остальное - одной строкой',
				'Калькуляторы и программы снова с шапкой и кнопкой назад на телефоне'
			],
			en: [
				'Privacy and Terms are easier to read: numbered clauses, real lists, calmer spacing',
				'Feedback now uses your account email, no manual edits',
				'Coach queue wording no longer assumes gender',
				'Requisites show only filled fields, the rest go in one muted line',
				'Calculators and programs have a header with a back arrow on phones again'
			]
		}
	},
	{
		version: '0.32.28',
		highlights: {
			ru: [
				'На Privacy, Terms и в Профиле шапка снова держится у верха и занимает всю ширину',
				'Убрали лишние отступы сверху и по бокам на этих экранах'
			],
			en: [
				'On Privacy, Terms and Profile the header sticks to the top again and spans the full width',
				'The extra top and side gaps are gone on those screens'
			]
		}
	},
	{
		version: '0.32.27',
		highlights: {
			ru: ['Аватар на главной снова круглый, не «голый» квадрат'],
			en: ['Home avatar is a round chip again, not a bare square']
		}
	},
	{
		version: '0.32.26',
		highlights: {
			ru: [
				'На главной снова нормальная шапка и нижняя навигация',
				'Ссылка «К содержимому» снова скрыта, пока не нажмёте Tab'
			],
			en: [
				'Home header and bottom nav look right again',
				'Skip-to-content stays hidden until you press Tab'
			]
		}
	},
	{
		version: '0.32.25',
		highlights: {
			ru: ['Локальный запуск снова не падает на проверке лимитов ИИ'],
			en: ['Local dev no longer crashes on the AI quota self-check']
		}
	},
	{
		version: '0.32.24',
		highlights: {
			ru: [
				'ИИ: жёсткий лимит длины запроса до модели',
				'Защита от спама оценок ИИ и подмены типа фото'
			],
			en: [
				'AI: hard brief length cap before the model',
				'Spam guard on AI ratings and image type spoofing'
			]
		}
	},
	{
		version: '0.32.23',
		highlights: {
			ru: [
				'Оплата Pro только через Platega',
				'Интеграцию ЮKassa убрали из приложения'
			],
			en: [
				'Pro checkout is Platega only',
				'YooKassa integration removed from the app'
			]
		}
	},
	{
		version: '0.32.22',
		highlights: {
			ru: [
				'Ввод веса и повторов меньше тормозит слабый телефон',
				'Секундомер подхода не перерисовывает весь экран тренировки'
			],
			en: [
				'Weight and reps typing is smoother on weak phones',
				'Set stopwatch no longer re-renders the whole live screen'
			]
		}
	},
	{
		version: '0.32.21',
		highlights: {
			ru: [
				'Форма обратной связи жёстче против спам-ботов',
				'Проверка Turnstile на отзыве, если ключи заданы'
			],
			en: [
				'Feedback form is harder for spam bots',
				'Turnstile on feedback when keys are set'
			]
		}
	},
	{
		version: '0.32.20',
		highlights: {
			ru: [
				'Соглашение ближе к шаблону банка',
				'Pro: тариф и оплата видны без входа',
				'В платеже только реальный email аккаунта'
			],
			en: [
				'Terms closer to the bank template',
				'Pro tariff and Pay visible without sign-in',
				'Checkout only with a real account email'
			]
		}
	},
	{
		version: '0.32.19',
		highlights: {
			ru: ['Служебная метка владельца сайта для проверки оплаты Pro'],
			en: ['Temporary site ownership mark for Pro payment review']
		}
	},
	{
		version: '0.32.18',
		highlights: {
			ru: [
				'Политика и условия по шаблону для оплаты Pro',
				'На экране Pro видны тариф, цена и кнопка оплаты',
				'Контакты поддержки: почта и форма обратной связи'
			],
			en: [
				'Privacy and terms match the Pro checkout template',
				'Pro screen shows plan, price, and Pay',
				'Support contacts: email and feedback form'
			]
		}
	},
	{
		version: '0.32.17',
		highlights: {
			ru: [
				'Сайт грузит меньше CSS/шрифтов и иконок на первом экране',
				'PWA не качает сотни превью упражнений при установке',
				'Таймер отдыха не тормозит весь экран тренировки'
			],
			en: [
				'First screen loads less CSS, fonts, and icons',
				'PWA install no longer precaches hundreds of exercise thumbs',
				'Rest timer no longer re-renders the whole live screen'
			]
		}
	},
	{
		version: '0.32.16',
		highlights: {
			ru: [
				'Первая страница сайта легче: меньше обрывов сети из РФ',
				'Если загрузка зависла: подсказка обновить страницу',
				'Pro оплачивается через Platega'
			],
			en: [
				'First page load is lighter: fewer cut-offs on restricted networks',
				'If load stalls: a prompt to reload the page',
				'Pro checkout runs through Platega'
			]
		}
	},
	{
		version: '0.32.15',
		highlights: {
			ru: [
				'Сайт на www.repdraft.xyz (Vercel)',
				'Старый .ru ведёт сюда, пока зона не закроется'
			],
			en: [
				'Site lives at www.repdraft.xyz (Vercel)',
				'Legacy .ru redirects here until that zone expires'
			]
		}
	},
	{
		version: '0.32.14',
		highlights: {
			ru: ['Деплой перезапускает Caddy: иконка с apex без лишнего редиректа'],
			en: ['Deploy restarts Caddy so the apex favicon is served without a redirect']
		}
	},
	{
		version: '0.32.13',
		highlights: {
			ru: [
				'В Google плитка сайта без обрезанного «Repdraft»: сначала квадратный mark',
				'Favicon для Яндекса: правильный Content-Type и отдача с apex без редиректа'
			],
			en: [
				'Google site tile keeps the full mark: square og:image comes first',
				'Yandex favicon: real Content-Type and apex serves the icon without a redirect'
			]
		}
	},
	{
		version: '0.32.12',
		highlights: {
			ru: [
				'Ещё 24 названия и 35 шагов техники под зал; статьи ↔ упражнения в обе стороны',
				'В статье cover с фото упражнения; в Live техника подгружается заранее',
				'Шит техники: крестик и Закрыть; превью тренировки с более низким хедером',
				'Проверка каталога в CI: кривые RU-имена и calques в шагах не проходят check'
			],
			en: [
				'24 more titles and 35 gym cue sheets; guides and exercises link both ways',
				'Article cover uses an exercise photo; Live prefetches technique steps',
				'Technique sheet: close X plus Close; shorter workout preview header',
				'Catalog RU quality gate in check:domain blocks bad titles and cue calques'
			]
		}
	},
	{
		version: '0.32.11',
		highlights: {
			ru: [
				'В Live техника показывает шаги и ссылку на карточку упражнения',
				'Русские описания без «кабель/машина/шкив»: звучат ближе к залу',
				'Поправлены кривые названия вроде «одной жим» и кросс-тренажёра'
			],
			en: [
				'Live technique now shows steps and a link to the exercise card',
				'Russian cue sheets drop cable/machine calques for gym speech',
				'Crooked titles like one-leg press wording and the cross-trainer name are fixed'
			]
		}
	},
	{
		version: '0.32.10',
		highlights: {
			ru: [
				'Высота нижней панели в Live считается по факту: подходы не прячутся под кнопками',
				'На узком экране «Сбросить» сжато в иконку, место отдано «Далее» и «Завершить»',
				'На планшете одна панель действий, без дубля Finish'
			],
			en: [
				'Live bottom bar height is measured so sets stay clear of the actions',
				'On narrow phones Discard shrinks to an icon so Next and Finish keep the primary column',
				'Tablets show one action bar, without a duplicate Finish'
			]
		}
	},
	{
		version: '0.32.9',
		highlights: {
			ru: [
				'В живой тренировке отдых стартует компактно; Finish не перекрывает вес и повторы при клавиатуре',
				'Помощь на Рекордах, плане, Live и в профиле открывается снизу листом',
				'Дневной лимит ИИ общий для серверов: один счётчик в облаке'
			],
			en: [
				'Live rest starts compact; Finish no longer covers weight and reps when the keyboard is open',
				'Help on Records, plan preview, Live and Profile opens as a bottom sheet',
				'Daily AI limits are shared across servers via one cloud counter'
			]
		}
	},
	{
		version: '0.32.8',
		highlights: {
			ru: [
				'Нижнее меню как на сайте: отступы, float и активная ячейка',
				'Тренировки ближе к вебу: цикл, поиск, карточки планов, история в шапке',
				'Иконки Phosphor; главная и панели в той же шкале'
			],
			en: [
				'Bottom nav matches the site: padding, float and full active cell',
				'Workouts closer to the web: cycle, search, plan cards, history in the header',
				'Phosphor icons; Home and panels share the same scale'
			]
		}
	},
	{
		version: '0.32.7',
		highlights: {
			ru: [
				'В live на телефоне Техника, История и Заменить - три кнопки над подходами, остальное в меню',
				'Кнопка «Далее» показывает следующее упражнение; в суперсете виден счётчик',
				'Заметка к упражнению открывается листом, не занимает место в логе'
			],
			en: [
				'On phone live, Technique, History and Replace sit as three chips above sets; the rest is in a menu',
				'Next shows the following exercise; supersets show their step count',
				'Exercise notes open in a sheet so they stay out of the set log'
			]
		}
	},
	{
		version: '0.32.6',
		highlights: {
			ru: [
				'Тренер снова собирает план по фразам вроде «собери день на спину»',
				'Сбой ответа больше не тратит дневной лимит ИИ',
				'Поле ввода в чате тренера не обрезает подсказку'
			],
			en: [
				'Coach builds a plan again for asks like “build a back day”',
				'A failed coach turn no longer spends your daily AI limit',
				'The coach input no longer clips its placeholder'
			]
		}
	},
	{
		version: '0.32.5',
		highlights: {
			ru: [
				'Чат тренера читается в светлой теме: пузыри и текст с нормальным контрастом',
				'Поле ввода и кнопки собраны в одну карточку, без наложения',
				'Тренер реже обрывается на пустом ответе; ошибки пишут, что делать дальше'
			],
			en: [
				'Coach chat is readable in light theme: bubbles and text have proper contrast',
				'Input and actions sit in one card without overlap',
				'Coach fails less on empty model replies; errors say what to try next'
			]
		}
	},
	{
		version: '0.32.4',
		highlights: {
			ru: [
				'На экране ИИ появился режим «Тренер»: можно спросить про план и подстройку в чате',
				'Предложенный план открывается в редакторе только после вашего подтверждения',
				'Pro пока в режиме раннего доступа: ИИ из аккаунта с лимитами, оплата подписки ещё не подключена'
			],
			en: [
				'The AI screen has a Coach mode: ask about a plan or a tune in chat',
				'A proposed plan opens in the editor only after you confirm',
				'Pro is early access for now: AI from an account with limits, paid checkout not connected yet'
			]
		}
	},
	{
		version: '0.32.3',
		highlights: {
			ru: [
				'Под планом ИИ появились 👍/👎: оценка помогает делать следующие планы лучше',
				'План больше не повторяет одну и ту же нагрузку во всех упражнениях',
				'«Болят ноги» теперь исключает и бёдра, и голени, а не что-то одно',
				'Генерация плана на несколько зон больше не зависает'
			],
			en: [
				'AI plans now take a 👍/👎: your rating helps make the next plans better',
				'A plan no longer repeats the same volume in every exercise',
				'“My legs hurt” now excludes both thighs and calves, not just one',
				'Multi-zone plan generation no longer hangs'
			]
		}
	},
	{
		version: '0.32.2',
		highlights: {
			ru: [
				'ИИ теперь работает только из аккаунта: гость видит «Войти», а не форму запроса',
				'Бесплатный аккаунт получает 3 запроса к ИИ в день и 1 распознавание по фото, Pro - больше',
				'Распознавание программы по фото теперь доступно и бесплатному аккаунту - один раз в день',
				'Excel и CSV по-прежнему без ограничений: файл разбирается на устройстве'
			],
			en: [
				'AI now works from an account only: a guest sees “Sign in” instead of the request form',
				'A free account gets 3 AI requests a day and 1 photo recognition, Pro gets more',
				'Program recognition from a photo is now available to a free account too - once a day',
				'Excel and CSV stay unlimited: the file is parsed on the device'
			]
		}
	},
	{
		version: '0.32.1',
		highlights: {
			ru: [
				'Тренер видит утреннюю очередь: кому написать первым, почему и с готовым текстом сообщения',
				'Черновик копируется или уходит в мессенджер, но отправляет его тренер: приложение никого не рассылает само',
				'Карточка закрывается на сегодня, а после отправки отдыхает три дня, чтобы не напоминать дважды',
				'В превью плана суперсет - один блок с шагами, а альтернативы «или» стоят внутри шага'
			],
			en: [
				'Trainers see a morning queue: who to message first, why, and with the text ready',
				'The draft is copied or handed to a messenger, but the trainer sends it: the app never messages anyone on its own',
				'A card hides for today, and after sending it rests for three days so the same nudge does not repeat',
				'In the plan preview a superset is one block with steps, and the “or” alternatives sit inside a step'
			]
		}
	},
	{
		version: '0.32.0',
		highlights: {
			ru: [
				'Тип подхода выбирается из четырёх: рабочий, разминка, дроп, отказ. Тап по номеру больше не крутит их подряд',
				'В живой тренировке открывается история этого упражнения без ухода с экрана',
				'Превью плана показывает суперсет и «или» отдельно, с кругами и лестницей как на сайте',
				'В билдере удалённое упражнение можно вернуть одним тапом. Очередь синка больше не застревает на одной битой записи'
			],
			en: [
				'Set type is a four-way pick: work, warm-up, drop, failure. Tapping the set number no longer cycles them',
				'Live workout opens this exercise’s history without leaving the screen',
				'Plan preview shows supersets and “or” groups clearly, with rounds and ladders like on the site',
				'In the builder, a removed exercise comes back with one tap. Sync no longer stalls behind one bad outbox row'
			]
		}
	},
	{
		version: '0.31.1',
		highlights: {
			ru: [
				'Планка и дорожка сразу открываются временем: секунды и минуты больше не нужно включать вручную',
				'Дорожка и другие тренажёры встают в план как 20 минут, планка - как 30 секунд',
				'В тренировке у кардио больше нет «Статус / Не отмечен»: есть поле повторов, а у времени - секундомер',
				'Нужны повторы вместо времени - переключатель «Считать по повторам» сохраняет выбор'
			],
			en: [
				'Planks and the treadmill open as time right away: seconds and minutes no longer need a manual switch',
				'A treadmill lands in the plan as 20 minutes, a plank as 30 seconds',
				'Cardio in the workout no longer shows “Status / Not marked”: it has a reps field, and timed sets have the stopwatch',
				'Need reps instead? “Count in reps” keeps that choice'
			]
		}
	},
	{
		version: '0.31.0',
		highlights: {
			ru: [
				'Планка, вис и стенка считаются секундами: в тренировке есть кнопка-секундомер, она сама записывает время подхода',
				'Дорожка, велосипед и эллипс считаются минутами: включается в плане, в тренировке поле «Минуты»',
				'Время видно в превью плана, итогах и истории: «45 сек» или «20 мин» вместо «45 повторов»',
				'В цикле открыта одна неделя и один день: свёрнутый день - строка с названием и числом упражнений, «Начать» рядом',
				'Шторка замены упражнения снова листается на iPhone',
				'Иконка в поиске: резкие размеры и логотип с габаритами на месте, поисковик подтянет их при следующем обходе'
			],
			en: [
				'Planks, hangs and wall sits count seconds: the workout has a stopwatch that logs the set time',
				'Treadmill, bike and elliptical count minutes: switch it on in the plan, the workout shows a Minutes field',
				'Time shows up in the plan preview, summary and history: “45 sec” or “20 min” instead of “45 reps”',
				'The cycle opens one week and one day: a folded day is a row with its name and exercise count, with Start next to it',
				'The exercise swap sheet scrolls on iPhone again',
				'Search icon: sharp sizes and a sized logo are in place, search engines pick them up on their next crawl'
			]
		}
	},
	{
		version: '0.30.0',
		highlights: {
			ru: [
				'Цикл показывает подходы, повторы и вес по каждому упражнению, а тренировка стартует уже с ними',
				'Отказ — главный сигнал: после отказа на верхнем весе нагрузка держится, а ранний отказ снижает вес',
				'Вес считается от грифа: обычная штанга 20 кг, EZ-гриф 10 кг, шаг под снаряд; в подсказке видно, что гриф уже внутри',
				'Заметка в тренировке больше не сохраняется на каждый символ: пишется после паузы или при закрытии',
				'Замена упражнения: шторка снова скроллится, а в списке нет упражнений из сегодняшней тренировки и каталожных дублей'
			],
			en: [
				'The cycle shows sets, reps and load per exercise, and the workout starts with them already filled in',
				'Failure is the main signal: a failed top set holds the load, failing early backs off',
				'Loads include the bar: a 20 kg bar, a 10 kg EZ bar, and real jumps per implement',
				'Workout notes no longer save on every character: they write after a pause or when the sheet closes',
				'Exercise swap: the sheet scrolls again, and the list skips today’s lifts and catalog duplicates'
			]
		}
	},
	{
		version: '0.29.2',
		highlights: {
			ru: [
				'«ИИ-тренер» разбирает прогресс веса, разгрузку, скачок объёма, пропущенные упражнения и перекос жимы/тяга',
				'На экране тренера подходы за неделю к цели 10+, и советы считаются по той же неделе',
				'Шесть новых статей в справочнике: следующий вес, волновой цикл, подстройка плана, инвентарь, программы, калькуляторы',
				'Калькуляторы: поле возраста пустое, 30 стоит подсказкой',
				'Подпись оценки тренировки переносится двумя ровными строками'
			],
			en: [
				'The AI coach now reads load progress, deloads, volume spikes, skipped exercises and a push/pull imbalance',
				'The coach screen shows weekly sets against a 10+ aim, and its advice is computed from the same week',
				'Six new guide articles: next load, wave cycle, tuning a plan, equipment, programs, calculators',
				'Calculators: the age field is empty with 30 as a hint',
				'The session rating caption wraps into two even lines'
			]
		}
	},
	{
		version: '0.29.1',
		highlights: {
			ru: [
				'Светлая тема: фиолетовая анимация больше не бегает по краям карточек',
				'«Волновой цикл» в тренировках стал короткой строкой: неделя и прогресс, а график и имя цикла живут на своей странице',
				'Название завершённой тренировки стало компактнее и больше не занимает пол-экрана',
				'Калькуляторы калорий и пульса больше не вписывают возраст 30 за вас: поле пустое, 30 стоит подсказкой',
				'Голени больше не отдельная группа в прогрессе: они входят в «Ноги», а бейдж «Меньше всего» просто называет самую маленькую долю',
				'Итоги тренировки показывают подходы за неделю к цели 10+ на группу вместо «отстаёт за 30 дней» по доле объёма',
				'Оценка тренировки видна в истории и в деталях, а страница обратной связи отправляет отзыв на почту без входа',
				'Подсказка веса в тренировке считается от 1ПМ: вес растёт настолько, насколько позволяет запас повторов, а не всегда на 2.5 кг',
				'В подборе упражнений плюс стоит по центру, а выбранные фильтры подсвечены'
			],
			en: [
				'Light theme: the purple animation no longer runs around card edges',
				'The wave cycle in Workouts is a short row now: week and progress, with the chart and cycle name on their own screen',
				'A finished workout title is compact now instead of eating half the screen',
				'The calorie and heart-rate calculators no longer fill in age 30 for you: the field is empty, 30 is a hint',
				'Calves are no longer a separate group in progress: they count as legs, and “Smallest share” is a neutral label, not a verdict',
				'The workout summary shows weekly sets per group against an aim of 10+ instead of a “lagging in 30 days” volume share',
				'Your session rating shows up in history and in details, and the feedback page mails a review without signing in',
				'The in-workout weight hint is built from your 1RM, so it adds as much load as your rep reserve allows',
				'In the exercise picker the plus is centred and picked filters are highlighted'
			]
		}
	},
	{
		version: '0.29.0',
		highlights: {
			ru: [
				'Подбор в билдере: карточки упражнений как в каталоге, фильтры чипами, добавленное подсвечено',
				'Активный пример на экране «Черновик с ИИ» читается сразу: белый текст на брендовой заливке',
				'Анкета: поле роста и веса в фокусе по общему правилу, лист не уезжает под клавиатуру',
				'Футер сайта больше не висит внутри приложения: ссылки переехали в профиль и на главную',
				'Профиль: отдельная группа «Документы», публичные разделы в «Поддержке»'
			],
			en: [
				'Builder quick pick: catalog-style exercise cards, filter chips, a highlighted add state',
				'The active example on the AI draft screen reads at a glance: white label on the brand fill',
				'Intake: height and weight focus follows the shared field rule, the sheet stays above the keyboard',
				'The site footer no longer follows you inside the app: those links moved to Profile and Home',
				'Profile: a separate Documents group and public sections under Support'
			]
		}
	},
	{
		version: '0.28.0',
		highlights: {
			ru: [
				'Подбор в билдере: что есть под рукой, потом мышцы, потом упражнения. Названия помнить не нужно',
				'Программы: закладки на будущее, время сессии и нужный инвентарь на карточке',
				'Телефон догнал сайт: программы, «Мой тренер», чистая история, «Далее» в тренировке не ждёт всех подходов',
				'Период прогресса (7, 30, 90, всё) теперь общий для главной и телефона',
				'Волновой цикл: объём на второй неделе, разгрузка на третьей'
			],
			en: [
				'Builder quick pick: your kit, then muscles, then exercises. No names to remember',
				'Programs: save for later, session time and required kit on every card',
				'The phone caught up: programs, My coach, cleaner history, Next no longer waits for every set',
				'One progress period (7, 30, 90, all) shared by home and the phone',
				'Wave cycle: volume peaks on week two, unloads on week three'
			]
		}
	},
	{
		version: '0.27.1',
		highlights: {
			ru: [
				'Правовые ссылки убраны с экрана тренировки, билдера и входа, чтобы не закрывать кнопки',
				'Ссылки на инструменты, программы и справочник остались на главной и в табах',
				'Подсказки и заметки на экранах читаются ровнее'
			],
			en: [
				'Legal links no longer sit on the workout, builder and sign-in screens',
				'Tools, programs and guide links stay on home and tabs',
				'Hints and notes across the app read smoother'
			]
		}
	},
	{
		version: '0.27.0',
		highlights: {
			ru: [
				'Калькуляторы 1ПМ, калорий, ИМТ и пульса: считаются на телефоне',
				'Программы на 4 недели: план собирается в один тап и дальше живёт как обычный',
				'Английские версии калькуляторов, программ и упражнений',
				'Волновой цикл и оценка тренировки: обе фичи остаются на устройстве'
			],
			en: [
				'1RM, calorie, BMI and heart-rate calculators, computed on your phone',
				'Four-week programs: one tap builds a normal plan you can edit',
				'English versions of tools, programs and exercises under /en',
				'Wave cycle and post-workout rating stay on your device'
			]
		}
	},
	{
		version: '0.26.1',
		highlights: {
			ru: [
				'Распознавание по фото: 4 попытки в день, Excel и CSV без ограничений',
				'Если сервис распознавания недоступен, попытка не сгорает'
			],
			en: [
				'Photo recognition: 4 tries a day, Excel and CSV stay unlimited',
				'If the recognition service is unavailable, the try is not spent'
			]
		}
	},
	{
		version: '0.26.0',
		highlights: {
			ru: [
				'«Подстроить под сегодня»: напиши, что болит или на чём сделать акцент, и получи вариант плана с изменениями',
				'Тот же вопрос не тратит второй запрос: повторный ответ приходит сразу',
				'Замена упражнения: выбор зоны и подсказки из похожих движений',
				'Распознавание программы: одна большая кнопка камеры, файл рядом',
				'Карточки тренера и «продолжить» на главной с ровными отступами'
			],
			en: [
				'"Tune today": write what hurts or what to focus on and get a plan variant with the changes',
				'The same request no longer costs a second call: a repeat answer arrives right away',
				'Exercise swap: pick a zone once, suggestions come from similar movements',
				'Program recognition: one big camera button, the file sits next to it',
				'Coach and "continue" cards on home have even spacing'
			]
		}
	},
	{
		version: '0.25.22',
		highlights: {
			ru: [
				'«Как в прошлый раз» больше не дублируется кнопкой: подсказка под подходом осталась одна',
				'История: тип подхода стоит рядом с номером, значения во всех плитках на одной линии',
				'Четвёртый подход в истории больше не растягивается на всю строку',
				'Лента примеров на экране ИИ-тренера не уезжает вбок при прокрутке'
			],
			en: [
				'"Same as last" is no longer duplicated by a button: one hint under the set remains',
				'History: the set type sits next to the number, values line up across tiles',
				'A fourth set in history no longer stretches across the whole row',
				'Example chips on the AI screen no longer slide sideways while scrolling'
			]
		}
	},
	{
		version: '0.25.21',
		highlights: {
			ru: [
				'«Как в прошлый раз»: вес и повторы из того же подхода прошлой тренировки',
				'После финиша под упражнением видно план и факт, с весом',
				'Подсказка на следующий раз: прибавить, повторить или лёгкая волна',
				'Фильтр по мышцам в каталоге снова одна лента, а не два ряда',
				'Шапка итоговой тренировки без рамки: значок и название плана'
			],
			en: [
				'"Same as last": weight and reps from the matching set of the last session',
				'After finishing, each exercise shows plan vs actual, with top weight',
				'Next-time hint: add weight, repeat, or take a lighter wave',
				'Catalog muscle filters scroll as one strip again, not two rows',
				'Summary header without the frame: just the mark and the plan name'
			]
		}
	},
	{
		version: '0.25.20',
		highlights: {
			ru: [
				'Иконка в поиске Google: целый знак, без обрезанной буквы',
				'Ссылка в мессенджере как была: знак и название рядом'
			],
			en: [
				'Google search icon: the mark stays whole, no cropped letter',
				'Messenger link preview stays: mark and name side by side'
			]
		}
	},
	{
		version: '0.25.19',
		highlights: {
			ru: [
				'Курсор-рука на ссылках-кнопках: восстановление из файла, вход по почте',
				'Экран входа: заголовок «Войти», без лишнего слогана над формой',
				'Меньше анимации на кнопках: без вечного блеска и «магнита»',
				'Карточки на десктопе ближе к фону страницы, без чужого серого',
				'Десктоп: шапка экрана без белой подложки поверх фона',
				'Кнопки без тёмной обводки, особенно при нажатии',
				'Настройка «Упростить анимации»: без декоративных эффектов',
				'Подстраницы настроек на десктопе уже не на всю ширину'
			],
			en: [
				'Hand cursor on link buttons: restore from file, email sign-in link',
				'Sign-in screen: clearer title, no extra tagline above the form',
				'Quieter button motion: no looping sheen or magnetic pull',
				'Desktop cards sit closer to the page wash, less cold grey',
				'Desktop: screen header no longer paints a white plate over the wash',
				'Buttons without a dark fringe, especially on press',
				'Reduce motion setting: turn off decorative effects',
				'Desktop settings subpages use a narrower column'
			]
		}
	},
	{
		version: '0.25.18',
		highlights: {
			ru: [
				'AI и coach: мягкое свечение на чате, подсказках и итоговой тренировке',
				'Пустые экраны и кнопки старта выглядят яснее, без лишнего шума',
				'Диктовка: кольцо вокруг микрофона, анимации паузятся вне экрана'
			],
			en: [
				'AI and coach: soft glow on chat, hints, and the workout summary',
				'Empty states and start CTAs read clearer without clutter',
				'Dictation mic ring; animations pause when offscreen'
			]
		}
	},
	{
		version: '0.25.17',
		highlights: {
			ru: [
				'Главная для гостя: лёгкое свечение рамки и блик на кнопке'
			],
			en: [
				'Guest home: soft border glow and CTA sheen'
			]
		}
	},
	{
		version: '0.25.16',
		highlights: {
			ru: [
				'SEO: meta Google и Яндекса снова в автодеплое'
			],
			en: [
				'SEO: Google and Yandex meta restored in auto-deploy'
			]
		}
	},
	{
		version: '0.25.15',
		highlights: {
			ru: [
				'SEO: meta подтверждения Google для www.repdraft.ru'
			],
			en: [
				'SEO: Google site verification meta for www.repdraft.ru'
			]
		}
	},
	{
		version: '0.25.14',
		highlights: {
			ru: [
				'Доки: прод на www.repdraft.ru и автодеплой на VPS'
			],
			en: [
				'Docs: production on www.repdraft.ru and VPS auto-deploy'
			]
		}
	},
	{
		version: '0.25.13',
		highlights: {
			ru: [
				'Яндекс: файл подтверждения сайта для www.repdraft.ru'
			],
			en: [
				'Yandex: site verification file for www.repdraft.ru'
			]
		}
	},
	{
		version: '0.25.12',
		highlights: {
			ru: [
				'Замена упражнения: список снова скроллится без фокуса в поиске'
			],
			en: [
				'Replace exercise: list scrolls again without focusing search'
			]
		}
	},
	{
		version: '0.25.11',
		highlights: {
			ru: [
				'Сайт: автодеплой на сервер в РФ после обновления main',
				'Адрес продакшена: www.repdraft.ru'
			],
			en: [
				'Web: auto-deploy to the Russia VPS after main updates',
				'Production address: www.repdraft.ru'
			]
		}
	},
	{
		version: '0.25.10',
		highlights: {
			ru: [
				'Сайт больше не на Vercel: только сервер в РФ',
				'Убрана опциональная веб-аналитика Vercel из настроек и политики'
			],
			en: [
				'Web no longer on Vercel: Russia VPS only',
				'Removed optional Vercel web analytics from settings and privacy'
			]
		}
	},
	{
		version: '0.25.9',
		highlights: {
			ru: [
				'SEO: готовы проверки Google и Яндекса для www.repdraft.ru',
				'Каноникал и sitemap уже на новом домене'
			],
			en: [
				'SEO: Google and Yandex verification hooks for www.repdraft.ru',
				'Canonical URLs and sitemap already on the new domain'
			]
		}
	},
	{
		version: '0.25.8',
		highlights: {
			ru: [
				'Сайт на сервере в РФ: стабильнее открывается без VPN',
				'Адрес тот же: www.repdraft.ru'
			],
			en: [
				'Site hosted in Russia: more reliable without a VPN',
				'Same address: www.repdraft.ru'
			]
		}
	},
	{
		version: '0.25.7',
		highlights: {
			ru: [
				'Сайт открывается на www.repdraft.ru',
				'Старые ссылки на .xyz переходят на новый адрес'
			],
			en: [
				'Site opens at www.repdraft.ru',
				'Old .xyz links move to the new address'
			]
		}
	},
	{
		version: '0.25.6',
		highlights: {
			ru: [
				'Анкета: показывается только после входа в аккаунт, сразу после логина',
				'Замена упражнения: фильтры по зонам свайпаются по горизонтали',
				'Замена упражнения: «Ничего не найдено» стало аккуратным состоянием с подсказкой',
				'Замена упражнения: подтверждение перед сбросом подходов',
				'Зал или дом: место выбирается в настройках, каталог подстраивается сам',
				'Домашний режим: число упражнений в карточках зон совпадает с домашним набором',
				'Профиль: корона Pro выше аватарки, «Repdraft Pro» — первой строкой в аккаунте'
			],
			en: [
				'Intake: shown only to signed-in users, right after sign-in',
				'Replace exercise: zone chips now swipe horizontally',
				'Replace exercise: a neat "Nothing found" state with a hint',
				'Replace exercise: confirmation before sets are reset',
				'Gym or home: pick your place in settings, the catalog follows',
				'Home mode: zone cards show counts from your home kit',
				'Profile: Pro crown above the avatar, "Repdraft Pro" first in the account section'
			]
		}
	},
	{
		version: '0.25.5',
		highlights: {
			ru: [
				'Настройки: одинаковая высота строк с тогглером и без',
				'Резервная копия: ровные отступы в карточке',
				'Аккаунт: «Выйти на всех устройствах» как обычная строка, подсказка под карточкой'
			],
			en: [
				'Settings: even row height with or without a toggle',
				'Backup: even padding inside the card',
				'Account: Sign out on all devices as a normal row, hint under the card'
			]
		}
	},
	{
		version: '0.25.4',
		highlights: {
			ru: [
				'Настройки: группы Аккаунт, Предпочтения и Поддержка, проще найти нужное',
				'Своё упражнение и распознавание с фото или Excel: стабильнее удаление и выбор файла',
				'Техника: правки описаний под реальные движения',
				'Выйти: отдельная кнопка внизу страницы аккаунта'
			],
			en: [
				'Settings: Account, Preferences, and Support groups so items are easier to find',
				'Custom exercise and photo/Excel recognize: steadier delete and file pick',
				'Technique: descriptions matched to the real moves',
				'Sign out: its own button at the bottom of the account page'
			]
		}
	},
	{
		version: '0.25.3',
		highlights: {
			ru: [
				'Профиль-хаб: место, тренировка, Pro и аккаунт на отдельных экранах',
				'Короткий опрос и режим Дом: каталог и ИИ по вашему набору',
				'Pro: статус и отмена только по реальной подписке, без ложных тостов',
				'Клиенты: спокойная загрузка, код копируется с пластины без лишней кнопки'
			],
			en: [
				'Profile hub: place, workout, Pro, and account on their own screens',
				'Short intake and Home mode: catalog and AI follow your kit',
				'Pro: status and cancel follow a real subscription, no false toasts',
				'Clients: calm loading; copy the invite from the code plate'
			]
		}
	},
	{
		version: '0.25.2',
		highlights: {
			ru: ['Мелкий технический патч: чище и тише сборка сайта'],
			en: ['Small tech patch: quieter, cleaner website builds']
		}
	},
	{
		version: '0.25.1',
		highlights: {
			ru: [
				'Pro: 149 ₽ в месяц или 1490 ₽ в год',
				'Описание в поиске и тексты справочника без длинных тире'
			],
			en: [
				'Pro: 149 RUB/month or 1490 RUB/year',
				'Search description and guide copy without long dashes'
			]
		}
	},
	{
		version: '0.25.0',
		highlights: {
			ru: [
				'Repdraft Pro: подписка в профиле (оплата на сайте через ЮKassa или Stripe)',
				'Распознавание программы с фото листа или из Excel/CSV в редактор (Pro)',
				'Черновик с ИИ: лимит 10 запросов в сутки (план и подсказки в редакторе)'
			],
			en: [
				'Repdraft Pro: subscribe in Profile (pay on the website via YooKassa or Stripe)',
				'Recognize a program from a paper photo or Excel/CSV into the builder (Pro)',
				'AI draft: 10 requests per day (plan and builder tune tips)'
			]
		}
	},
	{
		version: '0.24.1',
		highlights: {
			ru: [
				'Конструктор: подходы у нескольких упражнений меняются разом; «Выбрать все» - в один тап',
				'Отдых суперсета больше не обнуляется: введённое время остаётся и применяется к кругу',
				'Прогресс: выбранный период общий на Главной и в «Прогрессе»'
			],
			en: [
				'Builder: change sets across several exercises at once; select all in one tap',
				'Superset rest no longer resets: the time you enter stays and applies to the round',
				'Progress: the period you pick is shared between Home and Progress'
			]
		}
	},
	{
		version: '0.24.0',
		highlights: {
			ru: [
				'Новый вид: панели и шапка стали полупрозрачными, интерфейс глубже и спокойнее',
				'Экраны загрузки приведены к новому дизайну - ничего не прыгает, когда данные появляются',
				'Каталог: карточки групп теперь квадратные, без резких белых плит в тёмной теме',
				'Главная: блок тренера и баланс за 30 дней в новом оформлении'
			],
			en: [
				'New look: panels and headers are translucent, for a deeper, calmer interface',
				'Loading screens updated to match the new design - no jump when data loads',
				'Catalog: group tiles are now square, with no harsh white plates in dark mode',
				'Home: coach block and 30-day balance restyled'
			]
		}
	},
	{
		version: '0.23.9',
		highlights: {
			ru: [
				'ИИ-тренер: баланс за 30 дней и подсказки по группам, которых не было в последней тренировке',
				'Упражнение добавляется в выбранный план, а «Отменить» возвращает всё одним тапом',
				'Подсказку можно скрыть на 7 дней, а в профиле появится точка о новой',
				'«Клиенты»: тап по коду копирует его, «Поделиться» - одна кнопка, лишние дубли убраны',
				'Справочник: новые статьи про тренера, Прогресс и импорт истории'
			],
			en: [
				'AI coach: a 30-day balance plus hints for groups missing from your last workout',
				'Add an exercise to any plan - and undo it with one tap',
				'Hide a hint for 7 days; a dot in Profile tells you when a new one is ready',
				'Clients: tap the code to copy it, one Share button, duplicate actions removed',
				'Guide: new articles on coaching, Progress, and importing history'
			]
		}
	},
	{
		version: '0.23.8',
		highlights: {
			ru: [
				'Тренер может назначить вам тренировку - план появится на Главной',
				'Одно нажатие «Добавить план» - и он уже ваш, закреплён следующим',
				'План всегда один актуальный: новый заменяет прошлый',
				'На Главной и в профиле видно, какой план назначил тренер'
			],
			en: [
				'Your coach can assign you a workout - it shows up on Home',
				'One tap on "Add plan" makes it yours, pinned as the next one',
				'Only one active assignment: a new plan replaces the old one',
				'Home and Profile show which plan your coach assigned'
			]
		}
	},
	{
		version: '0.23.7',
		highlights: {
			ru: [
				'Клиенты: видно, кто тренировался, что было на последней тренировке и итоги',
				'На «Клиентах» появилась помощь - как подключить клиента по коду',
				'На «Прогрессе» и в «Итогах» кнопка «?» объясняет, откуда берутся цифры',
				'Упражнения: «Часто тренируете» добавляет недавнее упражнение в черновик одним тапом',
				'Главная: план на сегодня с оценкой времени и динамикой за неделю',
				'Вкладка браузера снова с новой иконкой'
			],
			en: [
				'Clients: see who trained, their last workout and their totals',
				'A help button on Clients explains how to connect a client by code',
				'Progress and workout summary: the «?» button explains where the numbers come from',
				'Exercises: "Frequently trained" adds a recent lift to your draft in one tap',
				'Home: today’s plan with a time estimate and week-over-week trend',
				'The browser tab shows the new icon again'
			]
		}
	},
	{
		version: '0.23.6',
		highlights: {
			ru: [
				'Прогресс: период 7, 30, 90 дней или всё время переключается одним тапом',
				'Прогресс: главные цифры крупнее, рост и снижение подсвечены зелёным и красным',
				'Прогресс: объём по неделям с понятными датами и числом тренировок',
				'Главная: быстрый переход в кабинет тренера',
				'Закладки теперь с сердцем на вебе и в приложении',
				'Без сети приложение открывает главную, а данные снова уходят сразу после связи'
			],
			en: [
				'Progress: switch between 7, 30, 90 days or all time with one tap',
				'Progress: bigger headline numbers, with gains and drops in green and red',
				'Progress: weekly volume with readable dates and workout counts',
				'Home: a quick link to the coach dashboard',
				'Bookmarks now use a heart on web and in the app',
				'Offline: the app opens Home and your data syncs as soon as you are back online'
			]
		}
	},
	{
		version: '0.23.5',
		highlights: {
			ru: [
				'Профиль на телефоне: имя и почту можно скопировать одним нажатием',
				'Фото профиля на телефоне: меню строками с иконками и кнопкой «Отмена»',
				'Убрать фото покрашено красным, чтобы не нажать случайно'
			],
			en: [
				'Phone profile: tap your name or email to copy it',
				'Phone profile photo: icon rows and a clear Cancel button',
				'Remove photo is red so it is hard to hit by accident'
			]
		}
	},
	{
		version: '0.23.4',
		highlights: {
			ru: [
				'ИИ-черновик: «без плеч» и «болят плечи» теперь реально исключают зону',
				'Подбор упражнений не подмешивает исключённые группы даже для добора до нужного числа',
				'Название плана больше не упоминает зоны, которые просили не трогать'
			],
			en: [
				'AI draft: "no shoulders" and "sore shoulders" now actually exclude the zone',
				'Exercise picks never mix in an excluded group, even to reach the minimum count',
				'The plan name no longer mentions zones you asked to skip'
			]
		}
	},
	{
		version: '0.23.3',
		highlights: {
			ru: [
				'Прогресс: серия недель, цель недели и лучшие подъёмы за месяц',
				'ИИ-тренер: у замены упражнения теперь есть объяснение: почему и на что менять',
				'Фото профиля: меню в виде строк с иконками и кнопкой «Отмена»',
				'Профиль: имя и почту можно скопировать одним нажатием'
			],
			en: [
				'Progress: weekly streak, weekly goal, and best lifts for the month',
				'AI coach: each exercise swap now explains why and what to',
				'Profile photo: icon rows and a clear Cancel button',
				'Profile: tap your name or email to copy it'
			]
		}
	},
	{
		version: '0.23.2',
		highlights: {
			ru: [
				'Кабинет тренера: статус клиента и просмотр подходов, отключение в профиле',
				'Кабинет клиентов и код приглашения на телефоне',
				'Телефон ближе к web: плавающий таббар, отступы и мягкие акценты',
				'Live, каталог, история и прогресс подтянуты к виду сайта'
			],
			en: [
				'Coach cabinet: client status and sets, disconnect in Profile',
				'Client cabinet and invite code on the phone',
				'Phone closer to web: floating tab bar, padding, soft accents',
				'Live, catalog, history, and progress match the site look'
			]
		}
	},
	{
		version: '0.23.1',
		highlights: {
			ru: [
				'Главная: итоги за 30 дней - тренировки и тоннаж, со ссылкой на прогресс',
				'Фото профиля: заметная кнопка «Выбрать фото», само меню выбора - снизу экрана',
				'ИИ-тренер: честные подсказки - если данных мало, так и говорит',
				'Тренировки и объём считаются одинаково на телефоне и в вебе'
			],
			en: [
				'Home: 30-day totals - workouts and volume, with a link to progress',
				'Profile photo: a clear Choose photo button, the picker opens at the bottom of the screen',
				'AI coach: honest hints - it says so when there is not enough data yet',
				'Workouts and volume count the same on phone and web'
			]
		}
	},
	{
		version: '0.23.0',
		highlights: {
			ru: [
				'Профиль: понятные настройки тренера и клиентов, защита от случайного выхода',
				'Новые иконки по всему приложению: аккуратные и без лишних оттенков',
				'Имя клиента видно тренеру сразу после подключения',
				'Аккаунт: удаление раскрывается по нажатию и не мешает'
			],
			en: [
				'Profile: clearer coach and client settings, confirm before signing out',
				'New icons across the app: clean and single-tone',
				'Coaches see the client name right after connecting',
				'Account: delete section expands on tap and stays out of the way'
			]
		}
	},
	{
		version: '0.22.6',
		highlights: {
			ru: [
				'Экран без аккаунта теперь называется «Пользователь» и выглядит как профиль',
				'Настройки компактнее, подсказки стоят рядом со своими полями',
				'Меньше технических слов в ошибках и подсказках',
				'В приложении служебные метрики скрыты от обычных пользователей'
			],
			en: [
				'Signed-out screen is now called User and follows the profile layout',
				'Settings are more compact, hints sit next to their fields',
				'Fewer technical terms in errors and hints',
				'Internal metrics are hidden from regular users in the app'
			]
		}
	},
	{
		version: '0.22.5',
		highlights: {
			ru: [
				'Фото профиля: кадрирование перед загрузкой и подтверждение удаления',
				'Экран настроек теперь называется «Профиль», блоки стали компактнее',
				'Подсказки прижаты к своим полям и переключателям, меньше пустого места',
				'Статистика посещений описана простыми словами'
			],
			en: [
				'Profile photo: crop before upload and confirm before deleting',
				'Settings screen is now called Profile, blocks are more compact',
				'Hints sit next to their fields and toggles, less empty space',
				'Visit statistics explained in plain words'
			]
		}
	},
	{
		version: '0.22.4',
		highlights: {
			ru: [
				'Импорт истории тренировок: Strong, Hevy, FitNotes и таблицы Excel',
				'Незнакомые упражнения можно сопоставить с каталогом прямо при импорте',
				'Приложение открывается без интернета и не теряет тренировку в зале',
				'Режим тренера: приглашение по коду и карточки клиентов',
				'Убрали игровые элементы: опыт, кампании и ачивки'
			],
			en: [
				'Import workout history: Strong, Hevy, FitNotes and Excel tables',
				'Map unknown exercises to the catalog during import',
				'The app opens offline and never loses a workout in the gym',
				'Coach mode: invite codes and client cards',
				'Removed game elements: XP, campaigns and achievements'
			]
		}
	},
	{
		version: '0.22.3',
		highlights: {
			ru: [
				'Сайт и телефон ближе по экранам: подписи, отступы и кнопки',
				'Телефон: детали после тренировки, история с пагинацией и удалением',
				'Профиль на сайте: вибро в конце отдыха, ровные отступы между блоками',
				'Русский интерфейс: «Кампания», «опыт», без «сессия» в подсказках',
				'Герой кампании: женская фигура, рабочая форма, старт тренировки без блокировки',
				'Персонаж создаётся с главной или из профиля, когда удобно'
			],
			en: [
				'Web and phone closer screen by screen: labels, spacing, controls',
				'Phone summary details; history pagination and delete confirm',
				'Web profile: rest-end haptic; even spacing between settings blocks',
				'Russian UI: Campaign, experience labels, no “session” in hints',
				'Campaign hero: female figure, working form, workout start not blocked',
				'Create your hero from Home or Profile when you want'
			]
		}
	},
	{
		version: '0.22.2',
		highlights: {
			ru: [
				'Пропуск знакомства на старте - сразу к тренировке',
				'Прогресс переехал в профиль; внизу 4 вкладки',
				'«Вес по неделям» над графиком веса в живой тренировке',
				'На сайте и телефоне: компактнее таймер отдыха и карточки конструктора',
				'Порядок тренировок на сайте - перетаскиванием, без кнопок «Выше» и «Ниже»',
				'На телефоне стартовый экран не сливается с текстом на светлом фоне'
			],
			en: [
				'Skip the intro and jump straight into the workout',
				'Progress now lives in Profile; 4 tabs at the bottom',
				'“Weight by week” label above the weight chart in a live workout',
				'Web and phone: more compact rest timer and builder cards',
				'Reorder workouts on the web by dragging, no up/down buttons',
				'Phone launch screen: text keeps contrast on both light and dark'
			]
		}
	},
	{
		version: '0.22.1',
		highlights: {
			ru: [
				'Рекорды на телефоне: поле заметки с обычной подписью',
				'На сайте план можно сдвинуть кнопками «Выше» и «Ниже»',
				'Живая тренировка и редактор на телефоне: меньше пустого места под списком',
				'На телефоне при запуске знак RP на чёрном экране'
			],
			en: [
				'Phone records: the note field has a real label',
				'On the web, move a plan up or down with buttons',
				'Phone live workout and builder: less empty space under the list',
				'Phone launch shows the RP mark on a black screen'
			]
		}
	},
	{
		version: '0.22.0',
		highlights: {
			ru: [
				'Сайт и телефон: одна нижняя навигация - Главная, Упражнения, Прогресс, Профиль',
				'Quest: герой в профиле, прогресс и подсказки с короткими CTA, ачивки после тренировки',
				'Живая тренировка: вес и повторы кнопками плюс и минус, прошлый результат в один тап',
				'Светлая тема на телефоне; HealthKit в development build после финиша, если включено'
			],
			en: [
				'Web and phone: one bottom nav - Home, Exercises, Progress, Profile',
				'Quest: hero on profile, progress and coach empty CTAs, achievements after workouts',
				'Live workout: nudge weight and reps, apply the last result in one tap',
				'Phone light theme; HealthKit in a development build after finish when enabled'
			]
		}
	},
	{
		version: '0.21.0',
		highlights: {
			ru: [
				'Клиент на телефоне (Expo): тот же цикл тренировки, что в веб-приложении',
				'Импорт бэкапа, избранное, свои упражнения и синхронизация с облаком на телефоне'
			],
			en: [
				'Phone client (Expo): the same workout loop as the web app',
				'Backup import, saved exercises, custom lifts, and cloud sync on phone'
			]
		}
	},
	{
		version: '0.20.2',
		highlights: {
			ru: [
				'Синхронизация: чип «Ждёт сохранения» снова пропадает, когда сеть и облако доступны',
				'Списки планов и рекордов: один свайп влево открывает оба действия, как в Сохранённых'
			],
			en: [
				'Sync: the waiting-to-save chip clears again when network and cloud are available',
				'Plans and records lists: one swipe left reveals both actions, same as Saved'
			]
		}
	},
	{
		version: '0.20.1',
		highlights: {
			ru: [
				'Иконка сайта в поиске: Яндекс и Google лучше находят и показывают логотип'
			],
			en: [
				'Site icon in search: Yandex and Google find and show the logo more reliably'
			]
		}
	},
	{
		version: '0.19.1',
		highlights: {
			ru: [
				'Свои упражнения: создавайте движения которых нет в каталоге - они сохраняются локально и доступны в любом плане',
				'В истории упражнения: прибавка или потеря веса относительно предыдущей сессии',
				'На экране результата: тоннаж vs предыдущая тренировка этого же плана',
				'Свои упражнения входят в резервную копию (экспорт / импорт)',
				'Страница упражнения стала намного легче - быстрее открывается на старых телефонах и слабой сети'
			],
			en: [
				'Custom exercises: create movements not in the catalog - saved locally, work in any plan',
				'Exercise history: weight delta vs previous session',
				'Summary screen: tonnage vs previous workout of the same plan',
				'Custom exercises are included in data backups (export / import)',
				'Exercise pages are now much lighter - faster on older phones and weak connections'
			]
		}
	},
	{
		version: '0.19.0',
		highlights: {
			ru: [
				'В Справочнике: статья «Тренировка с ИИ» со скриншотами',
				'В Сохранённых: свайп влево - быстрый перенос упражнения в конструктор',
				'Упражнения без сети: фотография подстраховывает, если гифку ещё не скачали',
				'В конструкторе: «Подобрать с ИИ» для подходов, повторов и отдыха',
				'ИИ опирается на шаблоны и похожие упражнения из каталога',
				'Русские названия упражнений: один порядок слов в списке и в карточке'
			],
			en: [
				'Guide: new «Training with AI» article with screenshots',
				'Saved: swipe left to move an exercise into the builder',
				'Exercises offline: the photo backs up if the GIF is not downloaded yet',
				'Builder: «Tune with AI» for sets, reps, and rest',
				'AI uses templates and similar catalog exercises',
				'Russian exercise titles: same word order in list and detail'
			]
		}
	},
	{
		version: '0.18.9',
		highlights: {
			ru: [
				'Запуск на компьютере: логотип снова по центру экрана'
			],
			en: [
				'Desktop launch: logo stays centered in the window'
			]
		}
	},
	{
		version: '0.18.8',
		highlights: {
			ru: [
				'Обновления приложения только с основной ветки: меньше лишних тестовых сборок'
			],
			en: [
				'App updates ship from the main branch only: fewer leftover test builds'
			]
		}
	},
	{
		version: '0.18.7',
		highlights: {
			ru: [
				'Иконка сайта лучше видна во вкладке и в поиске'
			],
			en: [
				'Site icon shows more reliably in the tab and search'
			]
		}
	},
	{
		version: '0.18.6',
		highlights: {
			ru: [
				'История и списки: ровнее отступ под строкой поиска',
				'Каталог: названия упражнений на нормальном тренажёрном русском'
			],
			en: [
				'History and lists: more even space under the search row',
				'Catalog: cleaner Russian exercise titles'
			]
		}
	},
	{
		version: '0.18.5',
		highlights: {
			ru: [
				'Удаление из списка: «Отменить» возвращает строку на то же место',
				'Длинные названия: тап по обрезанному тексту показывает полное имя',
				'Плавные переходы к упражнению, плану и истории',
				'Запуск: светлый и тёмный splash совпадают с темой'
			],
			en: [
				'List delete: Undo puts the row back in the same spot',
				'Long names: tap a truncated title to show the full name',
				'Smoother transitions into exercise, plan, and history',
				'Launch: light and dark splash match the theme'
			]
		}
	},
	{
		version: '0.18.4',
		highlights: {
			ru: [
				'Вход и восстановление пароля: безопаснее редиректы и лимит писем',
				'Подсказка установки: iPad и повторный показ после ухода с главной',
				'Диктовка и живая сессия: меньше сбоев на краю (вес, микрофон, ИИ-зоны)'
			],
			en: [
				'Sign-in and password recovery: safer redirects and email rate limits',
				'Install tip: iPad and show again after leaving Home',
				'Dictation and live session: fewer edge failures (weight, mic, AI zones)'
			]
		}
	},
	{
		version: '0.18.3',
		highlights: {
			ru: [
				'Поиск: исправлены ссылки сайта в sitemap и карточках страниц',
				'Заголовок главной без двойного имени приложения'
			],
			en: [
				'Search: fixed site links in the sitemap and page cards',
				'Home title no longer repeats the app name'
			]
		}
	},
	{
		version: '0.18.2',
		highlights: {
			ru: [
				'Поля входа: текст больше не съезжает на iPhone',
				'Лимит писем: одно сообщение, без красной подсветки email'
			],
			en: [
				'Sign-in fields: text no longer shifts on iPhone',
				'Email send limit: one message, no red highlight on the email field'
			]
		}
	},
	{
		version: '0.18.1',
		highlights: {
			ru: [
				'Только сайт и PWA: убрали оболочки магазинов приложений',
				'Черновик с ИИ на большом экране не растягивается на всю ширину',
				'Подсказка установки приложения только на главной сверху',
				'Диктовка: отдельные сообщения, если микрофон занят или недоступен'
			],
			en: [
				'Web and PWA only: app-store shells removed',
				'Draft with AI no longer stretches full width on large screens',
				'Install tip only on Home, at the top',
				'Dictation: clearer messages when the mic is busy or unavailable'
			]
		}
	},
	{
		version: '0.18.0',
		highlights: {
			ru: [
				'Черновик с ИИ: опиши тренировку словами - соберём план из каталога',
				'Вход с пустых тренировок и из конструктора',
				'Шаблоны зон (грудь+трицепс, спина+бицепс) и фильтр по мышцам',
				'Сценарии в профиле для всех; нативный splash без белой вспышки'
			],
			en: [
				'Draft with AI: describe a workout in words - we build a catalog plan',
				'Entry from empty workouts and from the builder',
				'Zone templates (chest+triceps, back+biceps) and muscle filtering',
				'Scenarios in profile for everyone; native splash without a white flash'
			]
		}
	},
	{
		version: '0.17.9',
		highlights: {
			ru: [
				'Каталог: фото упражнений без тёмных рамок вокруг картинки',
				'Клипы техники: повтор при сбое загрузки',
				'Меньше лишних тостов при добавлении в план и локальном сохранении',
				'Нижние кнопки ближе к краю экрана, без двойного отступа'
			],
			en: [
				'Catalog: exercise photos without dark frames around the image',
				'Technique clips: retry when loading fails',
				'Fewer extra toasts when adding to a plan or saving locally',
				'Bottom buttons sit closer to the screen edge'
			]
		}
	},
	{
		version: '0.17.8',
		highlights: {
			ru: [
				'Аккаунт: ровная сетка, отступы и компактный шит фото',
				'Конструктор: без тоста «Сохранено» на каждый чих и при открытии',
				'Избранное: один тост, без второго «Сохранено»',
				'Планшет и десктоп: выровнены ключевые экраны'
			],
			en: [
				'Account: even grid, spacing, and a compact photo sheet',
				'Builder: no Saved toast on every edit or on open',
				'Favorites: one toast, no extra Saved banner',
				'Tablet and desktop: key screens cleaned up'
			]
		}
	},
	{
		version: '0.17.7',
		highlights: {
			ru: [
				'Своё фото профиля на экране Аккаунт',
				'После сохранения: обычный тост «Сохранено», без чипа у «+»',
				'Язык и тема снова строкой с тапом',
				'Главная без дёрганья при возврате',
				'Общие отступы empty-state; «+» снова на пустых тренировках'
			],
			en: [
				'Custom profile photo on Account',
				'After save: a normal “Saved” toast, no chip next to +',
				'Language and theme back to tap-to-cycle rows',
				'Home stays still when returning from other tabs',
				'Shared empty-state spacing; + FAB back on empty workouts'
			]
		}
	},
	{
		version: '0.17.6',
		highlights: {
			ru: [
				'Кнопка «наверх» слева внизу, не мешает «+»',
				'«Наверх» крутит до самого верха списка',
				'Live: честные ошибки при полном хранилище, без пустых «0 подходов»',
				'Завершить доступна при открытой клавиатуре; кнопки в шите ≥48px'
			],
			en: [
				'Scroll-to-top sits bottom-left, clear of the + button',
				'Back-to-top actually reaches the top of the list',
				'Live: honest errors when storage is full, no empty 0-set history rows',
				'Finish stays tappable with the keyboard open; sheet CTAs ≥48px'
			]
		}
	},
	{
		version: '0.17.5',
		highlights: {
			ru: [
				'Внутренняя чистка: проще live-меню подходов и фильтр мышц',
				'Меньше служебного кода в списках тренировок'
			],
			en: [
				'Internal cleanup: simpler live set menu and muscle filter',
				'Less plumbing in the workouts list'
			]
		}
	},
	{
		version: '0.17.4',
		highlights: {
			ru: [
				'Короче подсказки на первой тренировке: вес × повторы, без лишних деталей',
				'В чеклисте «тренировка» вместо «план»; демо - главная кнопка',
				'Фильтр по мышцам в Моих тренировках; тема с первого визита как на устройстве',
				'Суперсет в билдере - главная кнопка; типы подходов всегда под рукой'
			],
			en: [
				'Shorter first-workout tips: weight × reps, no power-user extras yet',
				'Checklist says workout (not plan); demo is the primary button',
				'Muscle filter on My workouts; first visit follows device theme',
				'Superset is the primary builder action; set kinds stay available'
			]
		}
	},
	{
		version: '0.17.3',
		highlights: {
			ru: [
				'Офлайн: Home не зависает на скелете и не стирает локальные данные',
				'Галочка согласия снова обычного размера',
				'В Рекордах: свайп вправо в сохранённые, влево удалить',
				'Сброс и сценарии только в режиме тестирования'
			],
			en: [
				'Offline: Home leaves the skeleton and keeps local plans instead of wiping them',
				'Terms checkbox is back to a normal size',
				'Records: swipe right to save, swipe left to delete',
				'Wipe and scenarios stay behind tester mode'
			]
		}
	},
	{
		version: '0.17.2',
		highlights: {
			ru: [
				'Тренировка «Следующая» всегда сверху списка',
				'После финиша следующая = карточка под ней; пройденная уходит в конец очереди',
				'При перестановке список сам крутится у края экрана',
				'Шапка каталога без жёсткой линии: поиск и заголовок читаются одним блоком',
				'Фокус полей: сплошная accent-рамка, без рваных углов на iOS'
			],
			en: [
				'The Next workout stays at the top of the list',
				'After finish, Next is the card under it; the finished plan moves to the end of the queue',
				'While reordering, the list auto-scrolls near the screen edge',
				'Catalog header loses the hard rule: title and search read as one chrome block',
				'Field focus: solid accent border, no broken iOS corner outlines'
			]
		}
	},
	{
		version: '0.17.1',
		highlights: {
			ru: [
				'В технике упражнения сначала кадр, потом GIF. Офлайн без пустого квадрата',
				'Если превью нет, понятная заглушка вместо белой дыры',
				'Тип подхода в истории: компактный бейдж под весом×повторами'
			],
			en: [
				'Technique sheet shows a still first, then the GIF. No blank square offline',
				'Clear placeholder when preview media is missing',
				'Set kind in history: small badge under weight×reps'
			]
		}
	},
	{
		version: '0.17.0',
		highlights: {
			ru: [
				'Каркас нативного приложения (iOS / Android) поверх того же интерфейса',
				'Вход по ссылке из письма открывает приложение',
				'Условия использования, согласие при регистрации и опт-ин веб-аналитики'
			],
			en: [
				'Native app shell (iOS / Android) on the same workout UI',
				'Email sign-in links can open the app',
				'Terms of use, signup consent, and opt-in web analytics'
			]
		}
	},
	{
		version: '0.16.9',
		highlights: {
			ru: [
				'Заголовок экрана и шапка конструктора ближе к верхнему краю',
				'Конструктор: «Добавить» и «Сохранить» у нижнего края экрана',
				'Форма «Новый клип»: заголовок ближе к верху карточки'
			],
			en: [
				'Screen and builder headers sit closer to the top edge',
				'Builder: Add and Save stay pinned to the bottom of the screen',
				'New clip form: title sits closer to the top of the card'
			]
		}
	},
	{
		version: '0.16.8',
		highlights: {
			ru: [
				'Live: «Сбросить» и «Далее» у нижнего края; при клавиатуре кнопки скрываются',
				'На iPhone заставка при запуске тёмная, без белого кадра',
				'Тост не залезает на нижнее окно',
				'Фильтры и списки в окнах: галочка, длиннее список, без полосы прокрутки'
			],
			en: [
				'Live: Discard/Next stay at the bottom; hide while typing',
				'iPhone launch splash is dark, no blank white frame',
				'Toasts stay under bottom sheets',
				'Filters and sheet lists: checkmark, taller list, no scrollbar'
			]
		}
	},
	{
		version: '0.16.7',
		highlights: {
			ru: [
				'Тёмная тема по умолчанию',
				'Чётче шрифт и фокус с клавиатуры',
				'Спокойнее блик в логотипе',
				'В конструкторе поле под клавиатурой уезжает в центр экрана'
			],
			en: [
				'Dark theme by default',
				'Clearer type and keyboard focus',
				'Calmer logo highlight',
				'Builder: focused field scrolls to the middle of the screen'
			]
		}
	},
	{
		version: '0.16.6',
		highlights: {
			ru: [
				'Новый значок приложения: RP с пульсом',
				'В логотипе мягкий блик по линии пульса',
				'Обновлены иконки на экране телефона и при запуске'
			],
			en: [
				'New app icon: RP with a pulse',
				'A soft highlight moves along the pulse in the logo',
				'Updated icons for your phone home screen and app launch'
			]
		}
	},
	{
		version: '0.16.5',
		highlights: {
			ru: [
				'Нижние окна больше не двигают страницу за собой',
				'На тренировке тип подхода удобнее выбрать, удаление отдельно',
				'В каталоге фильтр снаряда справа, поиск всегда под шапкой',
				'Кнопка «Отменить» внизу, плюс и черновик поднимаются выше'
			],
			en: [
				'Bottom panels no longer scroll the page behind them',
				'In a workout, set type is easier to pick, delete is separate',
				'Catalog: equipment filter on the right, search stays under the header',
				'Undo sits at the bottom, + and draft buttons move up'
			]
		}
	},
	{
		version: '0.16.4',
		highlights: {
			ru: [
				'В профиле тап по версии открывает список изменений',
				'На тренировке «На все» для повторов работает как для веса',
				'Список тренировок подгружается при прокрутке',
				'В конструкторе снова видны подписи у подходов, повторов и отдыха',
				'Одинаковый поиск и фильтры в истории, планах и каталоге'
			],
			en: [
				'Tap the version in Profile to see recent changes',
				'In a workout, Apply to all for reps works like weight',
				'Workout list loads more as you scroll',
				'Builder: labels for sets, reps, and rest are visible again',
				'Same search and filters on history, plans, and catalog'
			]
		}
	},
	{
		version: '0.16.3',
		highlights: {
			ru: [
				'В истории фильтры и сколько найдено совпадений',
				'Свайп удаления стал стабильнее',
				'На карточке упражнения свайп вкладок удобнее с полей рекорда'
			],
			en: [
				'History: filters and how many matches you found',
				'Swipe to delete feels more reliable',
				'On an exercise card, swiping tabs works better from Record fields'
			]
		}
	},
	{
		version: '0.16.2',
		highlights: {
			ru: [
				'Лесенки повторов в конструкторе и на тренировке',
				'Тип подхода «до отказа»',
				'Мелкие правки пустых экранов'
			],
			en: [
				'Rep ladders in the builder and during a workout',
				'Failure set type',
				'Small fixes on empty screens'
			]
		}
	},
	{
		version: '0.16.1',
		highlights: {
			ru: [
				'На тренировке быстрый Last, заметки для кардио, меню действий',
				'В каталоге удобная сетка снарядов'
			],
			en: [
				'In a workout: quick Last, cardio notes, action menus',
				'Catalog: clearer equipment grid'
			]
		}
	},
	{
		version: '0.16.0',
		highlights: {
			ru: [
				'История упражнения во время тренировки в отдельном окне',
				'Фильтры истории: поиск, сегодня, период'
			],
			en: [
				'Exercise history during a workout in a side panel',
				'History filters: search, today, date range'
			]
		}
	}
] as const;

export type LocalizedChangelogRelease = {
	version: string;
	label: string;
	highlights: string[];
};

export function localizedChangelog(
	locale: AppLocale,
	limit = 5
): LocalizedChangelogRelease[] {
	return CHANGELOG.slice(0, limit).map((entry) => ({
		version: entry.version,
		label: `v${entry.version}`,
		highlights: entry.highlights[locale] ?? entry.highlights.en
	}));
}
