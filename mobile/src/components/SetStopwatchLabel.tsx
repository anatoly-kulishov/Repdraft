import { formatRestSec } from '@repdraft/i18n/format';
import { useEffect, useState } from 'react';
import { Text, type StyleProp, type TextStyle } from 'react-native';

/** 250ms set stopwatch; keeps ticks out of the live screen tree. */
export function SetStopwatchLabel({
	from,
	style
}: {
	from: number;
	style?: StyleProp<TextStyle>;
}) {
	const [now, setNow] = useState(() => Date.now());

	useEffect(() => {
		const id = setInterval(() => setNow(Date.now()), 250);
		return () => clearInterval(id);
	}, []);

	const sec = Math.max(0, Math.floor((now - from) / 1000));
	return <Text style={style}>{formatRestSec(sec)}</Text>;
}
