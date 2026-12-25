import { useEffect, useState } from 'react';
import { subscribeWorkDays, subscribeWorkers } from '../services/workerService';
import type { WorkDay, Worker } from '../types';

export function useWorkers() {
  const [workers, setWorkers] = useState<Worker[] | null>(null);
  const [workDays, setWorkDays] = useState<WorkDay[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const onError = () => setFailed(true);
    const unsubscribeWorkers = subscribeWorkers(setWorkers, onError);
    const unsubscribeDays = subscribeWorkDays(setWorkDays, onError);
    return () => {
      unsubscribeWorkers();
      unsubscribeDays();
    };
  }, []);

  return { workers: workers ?? [], workDays: workDays ?? [], loading: !workers || !workDays, failed };
}
