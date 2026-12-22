import type { Campaign, CreateCampaignInput } from '@agentry/shared';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { api } from '../../lib/api';
import FormDialog from '../ui/FormDialog';
import { useToast } from '../ui/Toast';
import CampaignFields, { campaignErrors } from './CampaignFields';

export default function CreateCampaignDialog({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate();
  const toast = useToast();
  const [form, setForm] = useState<Required<CreateCampaignInput>>({ name: '', goal: '', goal_link: '' });
  const [submitted, setSubmitted] = useState(false);
  const errors = campaignErrors(form);

  return (
    <FormDialog
      title="Create campaign"
      submitLabel="Create campaign"
      onClose={onClose}
      onSubmit={async () => {
        setSubmitted(true);
        if (Object.keys(errors).length > 0) return false;
        const { id } = await api<Campaign>('/campaigns', { method: 'POST', body: form });
        toast('Campaign created as a draft');
        navigate(`/campaigns/${id}`);
      }}
    >
      <CampaignFields value={form} errors={submitted ? errors : {}} onChange={setForm} />
    </FormDialog>
  );
}
