/**
 * 처음 화면에 보이지 않는 목표 콜아웃을 찾아갈 때의 다시 시도.
 *
 * 단계의 "있는지·개수·배치" 조건은 목표를 찾아간 뒤 한 번 본 화면으로 판정한다. 처음 찾아가기가 실패하면
 * (늦게 그려지는 영역 등) 뒤의 키 확인이 홈부터 다시 들어가 목표에 닿는 일이 있는데, 그때 앞서 내린
 * "보이지 않음" 판정이 그대로 남으면 같은 단계 안에서 결과가 서로 어긋난다. 그래서 판정 전에 정해진 횟수만큼
 * 다시 찾아가 보고(진입 직후가 아니면 reach가 홈부터 다시 들어간다), 끝내 못 가면 그 이유를 뒤 확인에도 넘긴다.
 */
export interface ReachMiss {
	reason: string;
}

export interface ReachOutcome<M extends ReachMiss> {
	/** 마지막 시도의 실패 (닿았으면 null) */
	miss: M | null;
	/** 실제로 찾아간 횟수 (첫 시도 포함) */
	attempts: number;
}

/**
 * reach를 처음 한 번 + retries번까지 부른다. 닿으면 바로 멈춘다.
 * onRetry는 다시 시도하기 직전에 앞 실패와 몇 번째 다시 시도인지(1부터)를 받는다 (기록용).
 */
export async function reachWithRetry<M extends ReachMiss>(
	reach: () => Promise<M | null>,
	retries: number,
	onRetry: (miss: M, retry: number) => void = () => undefined
): Promise<ReachOutcome<M>> {
	const limit = Math.max(0, Math.floor(retries));
	let miss = await reach();
	let attempts = 1;
	while (miss !== null && attempts <= limit) {
		onRetry(miss, attempts);
		miss = await reach();
		attempts++;
	}
	return { miss, attempts };
}
