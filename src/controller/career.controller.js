const JobPosition    = require('../model/job-position.model');
const CareerSettings = require('../model/career-settings.model');

const DEFAULT_EMPTY_MESSAGE = 'We currently have no open positions. Please check back soon.';

async function getActivePositions(req, res) {
    try {
        const positions = await JobPosition.find({ status: 'active' }).sort({ createdAt: -1 });
        return res.status(200).json({ positions });
    } catch (error) {
        return res.status(500).json({ message: 'Internal server error' });
    }
}

async function getAllPositions(req, res) {
    try {
        const positions = await JobPosition.find().sort({ createdAt: -1 });
        return res.status(200).json({ positions });
    } catch (error) {
        return res.status(500).json({ message: 'Internal server error' });
    }
}

async function createPosition(req, res) {
    try {
        const { title, location, workType, description, requirements, whatWeOffer, qualifications } = req.body;

        if (!title?.trim() || !location?.trim() || !workType || !description?.trim() || !requirements?.trim()) {
            return res.status(400).json({ message: 'All fields are required' });
        }

        if (!['Remote', 'On-site', 'Hybrid'].includes(workType)) {
            return res.status(400).json({ message: 'Work type must be Remote, On-site, or Hybrid' });
        }

        const position = await JobPosition.create({
            title:          title.trim(),
            location:       location.trim(),
            workType,
            description:    description.trim(),
            requirements:   requirements.trim(),
            ...(whatWeOffer?.trim()    && { whatWeOffer:    whatWeOffer.trim() }),
            ...(qualifications?.trim() && { qualifications: qualifications.trim() }),
        });

        return res.status(201).json({ message: 'Position created successfully', position });
    } catch (error) {
        return res.status(500).json({ message: 'Internal server error' });
    }
}

async function updatePosition(req, res) {
    try {
        const { id } = req.params;
        const { title, location, workType, description, requirements, whatWeOffer, qualifications, status } = req.body;

        if (!title?.trim() || !location?.trim() || !workType || !description?.trim() || !requirements?.trim()) {
            return res.status(400).json({ message: 'All fields are required' });
        }

        if (!['Remote', 'On-site', 'Hybrid'].includes(workType)) {
            return res.status(400).json({ message: 'Work type must be Remote, On-site, or Hybrid' });
        }

        if (status && !['active', 'inactive'].includes(status)) {
            return res.status(400).json({ message: 'Status must be active or inactive' });
        }

        const position = await JobPosition.findByIdAndUpdate(
            id,
            {
                title:          title.trim(),
                location:       location.trim(),
                workType,
                description:    description.trim(),
                requirements:   requirements.trim(),
                whatWeOffer:    whatWeOffer?.trim() || '',
                qualifications: qualifications?.trim() || '',
                ...(status && { status }),
            },
            { new: true }
        );

        if (!position) return res.status(404).json({ message: 'Position not found' });

        return res.status(200).json({ message: 'Position updated successfully', position });
    } catch (error) {
        return res.status(500).json({ message: 'Internal server error' });
    }
}

async function deletePosition(req, res) {
    try {
        const { id } = req.params;
        const position = await JobPosition.findByIdAndDelete(id);
        if (!position) return res.status(404).json({ message: 'Position not found' });
        return res.status(200).json({ message: 'Position deleted successfully' });
    } catch (error) {
        return res.status(500).json({ message: 'Internal server error' });
    }
}

async function togglePositionStatus(req, res) {
    try {
        const { id } = req.params;
        const position = await JobPosition.findById(id);
        if (!position) return res.status(404).json({ message: 'Position not found' });

        const newStatus = position.status === 'active' ? 'inactive' : 'active';
        position.status = newStatus;
        await position.save();

        return res.status(200).json({ message: `Position ${newStatus === 'active' ? 'published' : 'unpublished'} successfully`, position });
    } catch (error) {
        return res.status(500).json({ message: 'Internal server error' });
    }
}

async function getPositionById(req, res) {
    try {
        const { id } = req.params;
        const position = await JobPosition.findOne({ _id: id, status: 'active' });
        if (!position) return res.status(404).json({ message: 'Position not found' });
        return res.status(200).json({ position });
    } catch (error) {
        return res.status(500).json({ message: 'Internal server error' });
    }
}

async function getSettings(req, res) {
    try {
        const setting = await CareerSettings.findOne({ key: 'emptyPositionsMessage' });
        return res.status(200).json({
            emptyPositionsMessage: setting ? setting.value : DEFAULT_EMPTY_MESSAGE,
        });
    } catch (error) {
        return res.status(500).json({ message: 'Internal server error' });
    }
}

async function updateSettings(req, res) {
    try {
        const { emptyPositionsMessage } = req.body;

        if (!emptyPositionsMessage?.trim()) {
            return res.status(400).json({ message: 'Empty positions message is required' });
        }

        await CareerSettings.findOneAndUpdate(
            { key: 'emptyPositionsMessage' },
            { value: emptyPositionsMessage.trim() },
            { upsert: true, new: true }
        );

        return res.status(200).json({ message: 'Settings updated successfully', emptyPositionsMessage: emptyPositionsMessage.trim() });
    } catch (error) {
        return res.status(500).json({ message: 'Internal server error' });
    }
}

module.exports = {
    getActivePositions,
    getAllPositions,
    getPositionById,
    createPosition,
    updatePosition,
    deletePosition,
    togglePositionStatus,
    getSettings,
    updateSettings,
};
